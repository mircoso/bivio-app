// @vitest-environment node
/** What publishing on Cloudflare Workers static assets relies on. */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { renderNotFound, renderUpdating } from '../build/pages';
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

const OF_WORKERS_DEV = 'https://:worker.:account.workers.dev/*';

describe('the configuration of the hosting', () => {
  const config = () =>
    ts.parseConfigFileTextToJson('wrangler.jsonc', read('wrangler.jsonc')).config as Hosting;

  it('publishes the build as files, under the name of the app', () => {
    expect(config()).toMatchObject({ name: 'bivio', assets: { directory: './dist' } });
    expect(config().compatibility_date).toMatch(/^20\d\d-\d\d-\d\d$/);
  });

  it('runs the worker first for its routes, the moderation page and the drafts alone: files are served as before', () => {
    expect(config().main).toBe('./worker/index.ts');
    expect(config().assets).toMatchObject({
      binding: 'ASSETS',
      run_worker_first: ['/api/*', '/moderation*', '/moderazione*', '/new-books/*'],
    });
  });

  it('does not hold the secrets of the moderation page, which are set apart', () => {
    expect(JSON.stringify(config())).not.toMatch(/MODERATION_(KEY|TOTP)/);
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

    expect(scripts.deploy).toMatch(/build-site\.ts && .*wrangler deploy$/);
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
    const { [OF_WORKERS_DEV]: ofHost, ...paths } = rules(read('public/_headers'));

    for (const [path, set] of Object.entries(paths)) {
      expect(set, path).toEqual(['Cache-Control: no-cache']);
    }
    expect(Object.keys(paths).filter((path) => path.includes('*'))).toEqual([]);
    // Every path of the other addresses, but nothing of how long it is kept.
    expect(ofHost).toEqual(['X-Robots-Tag: noindex']);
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

describe('the page a new version is waited on', () => {
  const page = renderUpdating();
  const back = (address: string) => {
    const script = /<script>([\s\S]*)<\/script>/.exec(page)?.[1] as string;
    const link = { href: '' };
    const went: string[] = [];
    const location = {
      hash: new URL(address, 'https://books.example/updating.html').hash,
      replace: (to: string) => went.push(new URL(to, 'https://books.example/').href),
    };
    new Function('location', 'document', 'navigator', script)(
      location,
      { querySelector: () => link },
      {},
    );
    return { link, went };
  };

  it('asks for nothing, as that could hold the version back again', () => {
    expect(page).not.toMatch(/src=|url\(|fetch|import/);
    expect([...page.matchAll(/<link[^>]*href="([^"]*)"/g)].map(([, href]) => href)).toEqual([
      'data:,',
    ]);
  });

  it('goes back to where the reader was, also where there is no worker', () => {
    const { link, went } = back('#0?seed=5#/book/sample/read');

    expect(went).toEqual(['https://books.example/?seed=5&updated#/book/sample/read']);
    expect(link.href).toBe('./?seed=5&updated#/book/sample/read');
  });

  it.each(['', '#0', '#0//elsewhere.example', '#0/../../x', '#javascript:alert(1)'])(
    'goes to the library when the address says nothing it knows: %s',
    (address) => {
      expect(back(address).went).toEqual(['https://books.example/?updated']);
    },
  );
});

describe('the page a new version is waited on, when it never comes in', () => {
  it('loads itself again twice, then goes back', async () => {
    vi.useFakeTimers();
    try {
      const script = /<script>([\s\S]*)<\/script>/.exec(renderUpdating())?.[1] as string;
      const location = { hash: '#0?seed=5#/book/sample', reload: vi.fn(), replace: vi.fn() };
      const history = {
        replaceState: (_: null, __: string, hash: string) => void (location.hash = hash),
      };
      const navigator = {
        serviceWorker: { getRegistration: async () => ({ waiting: {}, active: {} }) },
      };
      // As many times as the page is loaded, up to more than it ever should.
      for (let load = 1; load <= 5 && location.reload.mock.calls.length === load - 1; load += 1) {
        new Function('location', 'document', 'navigator', 'history', script)(
          location,
          { querySelector: () => ({}) },
          navigator,
          history,
        );
        await vi.advanceTimersByTimeAsync(2_500);
      }

      expect(location.reload).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(location.replace).toHaveBeenLastCalledWith('./?seed=5&updated#/book/sample');
    } finally {
      vi.useRealTimers();
    }
  });
});
