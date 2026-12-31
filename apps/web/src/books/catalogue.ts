/**
 * The books of the app, made from the files found under `stories/`: one folder is one book, each
 * file in its `locales` folder is one language of it and each file in `images` one of its pictures.
 */
import {
  createEngine,
  isLanguageTag,
  parseLocale,
  parseStory,
  type Engine,
  type Story,
} from '@bivio/engine';
import type { Catalogue, Listing } from './listing';

export { bookText, type BookText, type Catalogue } from './listing';

/** A book whole: what is played. */
export interface Book extends Listing {
  story: Story;
  engine: Engine;
}

/** A catalogue whose books are all at hand. */
export interface WholeCatalogue extends Catalogue {
  books: Book[];
  /** The path of the `story.json` of each book, by id. */
  paths: Map<string, string>;
  /** Why each of the broken folders cannot be read. */
  reasons: Map<string, string>;
}

/** The content of each file, by path. */
type Modules = Readonly<Record<string, unknown>>;

const STORY_PATH = /\/stories\/([^/]+)\/story\.json$/;
const LOCALE_PATH = /\/stories\/([^/]+)\/locales\/([^/]+)\.json$/;

/** A picture the build has not found is left out: the book can be read without it. */
function picturesOf(story: Story, folder: string, images: Modules): Map<string, string> {
  const declared = [
    story.cover,
    ...Object.values(story.sections).map((section) => section.image),
    story.map?.image,
  ];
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

export function readBook(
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

export function loadCatalogue(
  stories: Modules,
  locales: Modules,
  images: Modules = {},
): WholeCatalogue {
  const files = new Map<string, Map<string, unknown>>();
  const books: Book[] = [];
  const opened = (id: string) => {
    const book = books.find((one) => one.id === id);
    return book && { book, kept: Promise.resolve(null) };
  };
  const catalogue: WholeCatalogue = {
    books,
    paths: new Map(),
    reasons: new Map(),
    broken: [],
    skipped: [],
    peek: opened,
    open: async (id) => {
      const found = opened(id);
      if (!found) {
        throw new Error(`There is no book "${id}"`);
      }
      return found;
    },
  };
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
        catalogue.reasons.set(folder, `Another folder has a book with the id "${book.id}"`);
      } else {
        catalogue.books.push(book);
        catalogue.paths.set(book.id, path);
      }
    } catch (error) {
      console.error(`The book in "${folder}" cannot be read`, error);
      catalogue.broken.push(folder);
      catalogue.reasons.set(folder, error instanceof Error ? error.message : String(error));
    }
  }
  return catalogue;
}
