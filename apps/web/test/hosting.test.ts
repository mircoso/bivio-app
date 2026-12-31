// @vitest-environment node
/** What publishing on Cloudflare Workers static assets relies on. */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { renderNotFound } from '../build/pages';
import type { Hosting } from '../scripts/hosting';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

/** The rules of a `_headers` file: the headers of each path. */
function rules(text: string): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  let path = '';
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) {
      continue;
    }
    if (/^\s/.test(line)) {
      found[path]?.push(line.trim());
    } else {
      path = line.trim();
      found[path] = [];
    }
  }
  return found;
}

describe('the configuration of the hosting', () => {
  const config = () =>
    ts.parseConfigFileTextToJson('wrangler.jsonc', read('wrangler.jsonc')).config as Hosting;

  it('publishes the build as files, under the name of the app', () => {
    expect(config()).toMatchObject({ name: 'bivio', assets: { directory: './dist' } });
    expect(config().compatibility_date).toMatch(/^20\d\d-\d\d-\d\d$/);
  });

  it('runs the worker first for the routes of the service alone, so files are served as before', () => {
    expect(config().main).toBe('./worker/index.ts');
    expect(config().assets).toMatchObject({ binding: 'ASSETS', run_worker_first: ['/api/*'] });
  });

  it('keeps the opinions in one database made by the migrations, and no log of requests', () => {
    expect(config().d1_databases).toMatchObject([{ binding: 'DB', migrations_dir: 'migrations' }]);
    expect(config().observability).toEqual({ enabled: false });
  });

  // Answering a missing file with the home page and 200 would have the worker keep that page
  // in its place.
  it('answers a missing file with a page that says so, as missing', () => {
    expect(config().assets.not_found_handling).toBe('404-page');
  });

  it('builds before it publishes, so that an old build is not sent out again', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

    expect(scripts.deploy).toBe('node scripts/check-deploy.ts && vite build && wrangler deploy');
  });

  it('has the page, the worker and the manifest asked about every time', () => {
    const headers = rules(read('public/_headers'));

    for (const path of ['/', '/index.html', '/sw.js', '/manifest.webmanifest']) {
      expect(headers[path], path).toEqual(['Cache-Control: no-cache']);
    }
  });

  // The rules of a path reach its "not found" answers too: under `assets/` a long-lived one would
  // have a browser remember that a file is missing.
  it('lets nothing be kept without asking again, so neither a "not found"', () => {
    const headers = rules(read('public/_headers'));

    for (const [path, set] of Object.entries(headers)) {
      expect(set, path).toEqual(['Cache-Control: no-cache']);
    }
    expect(Object.keys(headers).filter((path) => path.includes('*'))).toEqual([]);
  });
});

describe('the page for what is not there', () => {
  const page = renderNotFound({
    it: { notFound: { message: 'Non c’è.', home: 'Libreria' } },
    en: { notFound: { message: 'Not here.', home: 'Library' } },
    'pt-BR': { notFound: { message: 'Não <está> aqui.', home: 'Início' } },
  });

  it('says it in every language of the interface, the default one first', () => {
    expect(page).toContain('<html lang="en">');
    expect([...page.matchAll(/<p lang="([^"]+)">/g)].map(([, language]) => language)).toEqual([
      'en',
      'it',
      'pt-BR',
    ]);
    expect(page).toContain('Non c’è.');
  });

  it('leads back to the library from any address, and asks for nothing else', () => {
    expect(page).toContain('<a href="/">Libreria</a>');
    expect(page).not.toMatch(/src=|<link|<script|url\(/);
  });

  it('takes texts as texts', () => {
    expect(page).toContain('Não &lt;está&gt; aqui.');
  });
});
