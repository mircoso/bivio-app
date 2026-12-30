/**
 * The books of the app, made from the files found under `stories/`: one folder is one book, each
 * file in its `locales` folder is one language of it and each file in `images` one of its pictures.
 */
import {
  createEngine,
  fillPlaceholders,
  isLanguageTag,
  parseLocale,
  parseStory,
  type Engine,
  type Locale,
  type Story,
} from '@bivio/engine';
import { matchLanguage } from '../i18n/match';

export interface Book {
  id: string;
  story: Story;
  engine: Engine;
  locales: ReadonlyMap<string, Locale>;
  /** The base language of the story first, then the others in alphabetical order. */
  languages: string[];
  /** The address of each picture the story declares, by the path it declares it with. */
  images: ReadonlyMap<string, string>;
}

export interface Catalogue {
  books: Book[];
  /** Folders that could not be read as a book. */
  broken: string[];
  /** Locale files left out because their name is not a language tag. */
  skipped: string[];
}

/** The content of each file, by path. */
type Modules = Readonly<Record<string, unknown>>;

const STORY_PATH = /\/stories\/([^/]+)\/story\.json$/;
const LOCALE_PATH = /\/stories\/([^/]+)\/locales\/([^/]+)\.json$/;

/** A picture the build has not found is left out: the book can be read without it. */
function picturesOf(story: Story, folder: string, images: Modules): Map<string, string> {
  const declared = [story.cover, ...Object.values(story.sections).map((section) => section.image)];
  const found = new Map<string, string>();
  for (const picture of declared) {
    if (!picture) {
      continue;
    }
    const path = Object.keys(images).find((name) =>
      name.endsWith(`/stories/${folder}/${picture.src}`),
    );
    const address = path === undefined ? undefined : images[path];
    if (typeof address === 'string') {
      found.set(picture.src, address);
    } else {
      console.warn(`${folder}/${picture.src} is not there`);
    }
  }
  return found;
}

function readBook(
  folder: string,
  document: unknown,
  files: ReadonlyMap<string, unknown>,
  images: Modules,
): Book {
  const story = parseStory(document);
  const locales = new Map(
    [...files].map(([language, texts]) => [language, parseLocale(texts)] as const),
  );
  if (!locales.has(story.baseLanguage)) {
    throw new Error(`No locale for the base language "${story.baseLanguage}"`);
  }
  const others = [...locales.keys()].filter((language) => language !== story.baseLanguage).sort();
  return {
    id: story.id,
    story,
    engine: createEngine(story),
    locales,
    languages: [story.baseLanguage, ...others],
    images: picturesOf(story, folder, images),
  };
}

export function loadCatalogue(stories: Modules, locales: Modules, images: Modules = {}): Catalogue {
  const files = new Map<string, Map<string, unknown>>();
  const catalogue: Catalogue = { books: [], broken: [], skipped: [] };
  for (const [path, texts] of Object.entries(locales)) {
    const [, folder, language] = LOCALE_PATH.exec(path) ?? [];
    if (folder === undefined || language === undefined) {
      continue;
    }
    // The platform cannot name or format such a language: the book is offered without it.
    if (isLanguageTag(language)) {
      files.set(folder, (files.get(folder) ?? new Map()).set(language, texts));
    } else {
      const file = `${folder}/locales/${language}.json`;
      console.error(`"${language}" is not a language tag: ${file} is left out`);
      catalogue.skipped.push(file);
    }
  }

  for (const path of Object.keys(stories).sort()) {
    const folder = STORY_PATH.exec(path)?.[1];
    if (folder === undefined) {
      continue;
    }
    try {
      const book = readBook(folder, stories[path], files.get(folder) ?? new Map(), images);
      // Saves are kept by story id: two books sharing one would overwrite each other.
      if (catalogue.books.some((other) => other.id === book.id)) {
        catalogue.broken.push(folder);
      } else {
        catalogue.books.push(book);
      }
    } catch (error) {
      console.error(`The book in "${folder}" cannot be read`, error);
      catalogue.broken.push(folder);
    }
  }
  return catalogue;
}

export interface BookText {
  /** The text of a key, with the answers of the reader in place of their placeholders. */
  (key: string, variables?: Readonly<Record<string, string>>): string;
  /** The language the texts are really in. */
  language: string;
}

/** The texts of a book in a language, or in its base language when it does not have that one. */
export function bookText(book: Book, language: string): BookText {
  const chosen = matchLanguage(language, book.languages) ?? book.story.baseLanguage;
  const texts = book.locales.get(chosen) ?? {};
  const base = book.locales.get(book.story.baseLanguage) ?? {};
  const text = (key: string, variables: Readonly<Record<string, string>> = {}) =>
    fillPlaceholders(texts[key] ?? base[key] ?? '', variables);
  return Object.assign(text, { language: chosen });
}
