// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildManifest, readInterfaceTexts } from '../build/manifest';

const path = (file: string) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const app = (name: string, tagline: string) => ({ app: { name, tagline } });
const styles = readFileSync(path('src/styles.css'), 'utf8');
/** The first value a token has: the one of the light colours. */
const token = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(styles)?.[1];

describe('the web app manifest', () => {
  const manifest = buildManifest({
    it: app('Bivio', 'Libri'),
    en: app('Bivio', 'Books'),
    'pt-BR': app('encruzilhada', 'Livros'),
  });

  it('is in English, with what differs given for each other language', () => {
    expect(manifest).toMatchObject({
      lang: 'en',
      name: 'Bivio',
      short_name: 'Bivio',
      description: 'Books',
      name_localized: { 'pt-BR': 'encruzilhada' },
      short_name_localized: { 'pt-BR': 'encruzilhada' },
      description_localized: { it: 'Libri', 'pt-BR': 'Livros' },
    });
  });

  it('gives nothing for a language that says the same as the default', () => {
    const same = buildManifest({ it: app('Bivio', 'Libri'), en: app('Bivio', 'Books') });

    expect(Object.keys(same)).not.toContain('name_localized');
    expect(Object.keys(same)).not.toContain('short_name_localized');
    expect(same.description_localized).toEqual({ it: 'Libri' });
  });

  it('opens in its own window, from whatever folder it is served', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
  });

  it('takes the colour of the page from the style sheet', () => {
    expect(manifest.background_color).toBe(token('paper'));
    expect(manifest.theme_color).toBe(token('paper'));
  });

  it('has the icons browsers ask for, the adaptive ones apart', () => {
    expect(manifest.icons?.map(({ sizes, purpose, type }) => [sizes, purpose, type])).toEqual([
      ['192x192', 'any', 'image/png'],
      ['512x512', 'any', 'image/png'],
      ['192x192', 'maskable', 'image/png'],
      ['512x512', 'maskable', 'image/png'],
    ]);
  });

  it('is made from the interface languages present, whichever they are', () => {
    const files = readdirSync(path('src/locales')).map((file) => file.replace('.json', ''));

    expect(Object.keys(readInterfaceTexts(path('src/locales'))).sort()).toEqual(files.sort());
  });
});
