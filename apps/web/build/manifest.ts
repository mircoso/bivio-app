/** The web app manifest, made from the languages of the interface when the app is built. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ManifestOptions } from 'vite-plugin-pwa';
import { PAGE_COLOURS } from './colours.ts';

/** The language of a browser that matches none of the others. */
const DEFAULT_LANGUAGE = 'en';

export interface AppTexts {
  app: { name: string; tagline: string };
  notFound: { message: string; home: string };
}

/** Members read by browsers that localise the manifest; the others ignore them. */
export type Manifest = Partial<ManifestOptions> & {
  name_localized?: Record<string, string>;
  short_name_localized?: Record<string, string>;
  description_localized?: Record<string, string>;
};

function isLanguage(name: string): boolean {
  try {
    return Intl.getCanonicalLocales(name).length === 1;
  } catch {
    return false;
  }
}

/** The texts of the interface by language, from the files of a folder. */
export function readInterfaceTexts(folder: string): Record<string, AppTexts> {
  return Object.fromEntries(
    readdirSync(folder)
      .filter((file) => file.endsWith('.json') && isLanguage(file.slice(0, -'.json'.length)))
      .map((file) => [
        file.slice(0, -'.json'.length),
        JSON.parse(readFileSync(join(folder, file), 'utf8')) as AppTexts,
      ]),
  );
}

/** The member giving a text in the other languages where it differs from the default one. */
function localized(
  member: `${'name' | 'short_name' | 'description'}_localized`,
  texts: Readonly<Record<string, Pick<AppTexts, 'app'>>>,
  read: (texts: Pick<AppTexts, 'app'>) => string,
): Manifest {
  const fallback = texts[DEFAULT_LANGUAGE] as Pick<AppTexts, 'app'>;
  const others = Object.entries(texts)
    .filter(([, other]) => read(other) !== read(fallback))
    .map(([language, other]) => [language, read(other)]);
  return others.length === 0 ? {} : { [member]: Object.fromEntries(others) };
}

const icon = (file: string, size: number, purpose: 'any' | 'maskable') => ({
  src: `icons/${file}-${size}.png`,
  sizes: `${size}x${size}`,
  type: 'image/png',
  purpose,
});

export function buildManifest(texts: Readonly<Record<string, Pick<AppTexts, 'app'>>>): Manifest {
  const { app } = texts[DEFAULT_LANGUAGE] as Pick<AppTexts, 'app'>;
  const name = (other: Pick<AppTexts, 'app'>) => other.app.name;
  return {
    lang: DEFAULT_LANGUAGE,
    name: app.name,
    short_name: app.name,
    description: app.tagline,
    ...localized('name_localized', texts, name),
    ...localized('short_name_localized', texts, name),
    ...localized('description_localized', texts, (other) => other.app.tagline),
    display: 'standalone',
    // Relative to the manifest, so the app installs from any folder of a server.
    start_url: './',
    scope: './',
    background_color: PAGE_COLOURS.light,
    theme_color: PAGE_COLOURS.light,
    icons: [
      icon('icon', 192, 'any'),
      icon('icon', 512, 'any'),
      icon('maskable', 192, 'maskable'),
      icon('maskable', 512, 'maskable'),
    ],
  };
}
