/** A device and a server for the tests of the books kept on it. */
import type { BooksCache } from '../books/kept';
import type { BookCard, BookPackage, LibraryData } from '../books/library';
import { english, italian, story } from './book';

export const BASE = 'https://example.org/bivio/';

export const at = (path: string) => new URL(path, BASE).href;

export interface FakeCache extends BooksCache {
  entries: Map<string, Response>;
  /** The paths kept, from the folder of the app, in order. */
  paths: () => string[];
  /** Refuses whatever is put from now on, as a full device does; or takes it again. */
  full: (refuse?: boolean) => void;
}

export function fakeCache(): FakeCache {
  const entries = new Map<string, Response>();
  let refuses = false;
  return {
    entries,
    paths: () => [...entries.keys()].map((url) => url.slice(BASE.length)).sort(),
    full: (refuse = true) => (refuses = refuse),
    match: async (url) => entries.get(url)?.clone(),
    put: async (url, response) => {
      if (refuses) {
        throw new DOMException('No room', 'QuotaExceededError');
      }
      entries.set(url, response);
    },
    delete: async (url) => entries.delete(url),
    keys: async () => [...entries.keys()].map((url) => ({ url })),
  };
}

const TYPES: Record<string, string> = { json: 'application/json', svg: 'image/svg+xml' };

export interface Server {
  fetcher: (url: string) => Promise<Response>;
  /** What it serves, by path from the folder of the app. */
  files: Map<string, string>;
  /** Every path asked for. */
  asked: string[];
  online: boolean;
}

export function server(files: Record<string, string>): Server {
  const served: Server = {
    files: new Map(Object.entries(files)),
    asked: [],
    online: true,
    fetcher: async (url) => {
      const path = url.slice(BASE.length);
      served.asked.push(path);
      if (!served.online) {
        throw new TypeError('Failed to fetch');
      }
      const body = served.files.get(path);
      if (body === undefined) {
        return new Response('<!doctype html>', { status: 404 });
      }
      const type = TYPES[path.slice(path.lastIndexOf('.') + 1)] ?? 'text/html';
      return new Response(body, { headers: { 'content-type': type } });
    },
  };
  return served;
}

const scene = { src: 'images/hall.svg', altKey: 'alt.hall' };

/**
 * One version of the sample book: its file and its picture, told apart by `version`; `apart` from
 * the app, as those are that wait.
 */
export function version(number: number, id = 'sample', apart = false) {
  const picture = apart
    ? `new-books/${id}/img/hall-${number}.svg`
    : `assets/img/hall-${number}.svg`;
  const content: BookPackage = {
    story: {
      ...story,
      id,
      sections: { ...story.sections, hall: { ...story.sections.hall, image: scene } },
    },
    locales: {
      it: { ...italian, 'alt.hall': `Atrio ${number}` },
      en: { ...english, 'alt.hall': `Hall ${number}` },
    },
    pictures: { [scene.src]: picture },
  };
  const file = apart ? `new-books/${id}/v${number}.json` : `books/${id}.v${number}.json`;
  return {
    file,
    picture,
    files: { [file]: JSON.stringify(content), [picture]: `<svg>${number}</svg>` },
  };
}

export const cardOf = (id: string, file: string): BookCard => ({
  id,
  baseLanguage: 'it',
  languages: ['it', 'en'],
  titleKey: 'title',
  texts: { it: { title: italian.title as string } },
  file,
});

/** A library whose books are at the files given. */
export function libraryOf(files: Record<string, string>): LibraryData {
  return {
    books: Object.entries(files).map(([id, file]) => cardOf(id, file)),
    broken: [],
    skipped: [],
  };
}
