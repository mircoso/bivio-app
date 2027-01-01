/**
 * The books of a build, made from the book folders: one folder is one book, each file in its
 * `locales` folder is one language of it and each file in `images` one of its pictures.
 *
 * The app carries only a card for each book. The whole of a book goes into one file named after
 * its content, and each picture into a file named after its own, so that a version of a book is
 * never read with a part of another.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport, type Plugin } from 'vite';
import { ABOUT_KEYS, aboutOf, CARD_KEYS } from '../src/books/about.ts';
import type { Book, loadCatalogue } from '../src/books/catalogue.ts';
import type { BookCard, BookPackage, LibraryData } from '../src/books/library.ts';
import { APART, DIFFERENCES, FORMAT, INDEX } from '../src/books/shared.ts';
import type { BookIndex, Differences, Unreadable } from '../src/books/shared.ts';
import { forChildren } from '../src/books/audience.ts';
import { withNeeds } from '../src/books/needs.ts';
import { takePlan } from '../src/books/plan.ts';

/** The types of picture a book may have, as `story-check` accepts them. */
export const PICTURE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'webp'];
const PICTURE = new RegExp(`\\.(${PICTURE_EXTENSIONS.join('|')})$`);

/** The files of the build kept on the device as soon as the app is. */
export const KEPT_OFFLINE = '**/*.{html,js,css,woff2,svg,png,jpg,jpeg,webp,webmanifest}';

/**
 * The folders of books of a repository that the app of a build in this mode has. Books being written,
 * under `drafts`, are read while developing and testing, and are part of no published app: the
 * official site has them apart (`LibraryOptions.apart`).
 */
export const bookFolders = (mode: string, repository: string) => [
  join(repository, 'stories'),
  ...(mode === 'development' || mode === 'e2e' ? [join(repository, 'drafts')] : []),
];

const hash = (content: string | Buffer) =>
  createHash('sha256').update(content).digest('base64url').slice(0, 12);

export interface Library {
  data: LibraryData;
  /** What the build publishes besides the app: content by path. */
  files: Map<string, string | Buffer>;
  /** Every file that has been read. */
  sources: string[];
  /** The folders of `data.broken`, with the reason. */
  broken: Unreadable[];
}

const listed = (folder: string) => (existsSync(folder) ? readdirSync(folder).sort() : []);

interface Read {
  stories: Record<string, unknown>;
  locales: Record<string, unknown>;
  images: Record<string, string>;
  /** The content of each picture, by the name it would be published with. */
  pictures: Map<string, Buffer>;
  sources: string[];
}

function readFolders(folders: readonly string[]): Read {
  const read: Read = { stories: {}, locales: {}, images: {}, pictures: new Map(), sources: [] };
  const json = (file: string): unknown => {
    read.sources.push(file);
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${file} is not JSON: ${(error as Error).message}`, { cause: error });
    }
  };

  folders.forEach((root, index) => {
    for (const folder of listed(root)) {
      const at = join(root, folder);
      const key = `${index}/stories/${folder}`;
      if (!statSync(at).isDirectory() || !existsSync(join(at, 'story.json'))) {
        continue;
      }
      read.stories[`${key}/story.json`] = json(join(at, 'story.json'));
      for (const file of listed(join(at, 'locales')).filter((name) => name.endsWith('.json'))) {
        read.locales[`${key}/locales/${file}`] = json(join(at, 'locales', file));
      }
      for (const file of listed(join(at, 'images')).filter((name) => PICTURE.test(name))) {
        const path = join(at, 'images', file);
        const content = readFileSync(path);
        const name = `${hash(content)}${file.slice(file.lastIndexOf('.'))}`;
        read.sources.push(path);
        read.pictures.set(name, content);
        read.images[`${key}/images/${file}`] = name;
      }
    }
  });
  return read;
}

/** Where the files of a book go: `name` is made from the content of the file. */
interface Places {
  book: (id: string, name: string) => string;
  picture: (id: string, name: string) => string;
  cover: (id: string, name: string) => string;
}
const IN_THE_APP: Places = {
  book: (id, name) => `books/${id}.${name}`,
  picture: (_id, name) => `assets/img/${name}`,
  cover: (_id, name) => `assets/covers/${name}`,
};
/** With the book in each address: the server decides by it who is given the file. */
const PUT_APART: Places = {
  book: (id, name) => `${APART}${id}/${name}`,
  picture: (id, name) => `${APART}${id}/img/${name}`,
  cover: (id, name) => `${APART}${id}/cover/${name}`,
};

/** The card of a book and its file, with the pictures it publishes. */
function published(
  book: Book,
  key: string,
  read: Read,
  files: Library['files'],
  places: Places,
): BookCard {
  const folder = key.slice(0, -'story.json'.length);
  const { titleKey, descriptionKey, cover, baseLanguage } = book.story;

  const pictures = Object.fromEntries(book.images);
  // The cover is shown by the library, so it is kept with the app, apart from the other pictures.
  for (const [src, name] of book.images) {
    const address = places[src === cover?.src ? 'cover' : 'picture'](book.id, name);
    files.set(address, read.pictures.get(name) as Buffer);
    pictures[src] = address;
  }

  const about = aboutOf(book.story);
  const inFile = Object.fromEntries(
    Object.entries(about).filter(([name]) => !CARD_KEYS.includes(name)),
  );
  const { story, plan } = takePlan(
    Object.fromEntries(
      Object.entries(read.stories[key] as object).filter(
        ([name]) => !(ABOUT_KEYS as readonly string[]).includes(name),
      ),
    ),
  );
  const locales = Object.fromEntries(
    book.languages.map((language) => [language, read.locales[`${folder}locales/${language}.json`]]),
  );
  const content: BookPackage = {
    story: withNeeds(story, locales),
    ...(Object.keys(inFile).length > 0 && { about: inFile }),
    ...(plan && { plan }),
    locales,
    pictures,
  };
  const text = JSON.stringify(content);
  const file = places.book(book.id, `${hash(text)}.json`);
  files.set(file, text);

  const shown = [titleKey, descriptionKey, cover?.altKey];
  const coverAddress = cover && pictures[cover.src];
  return {
    id: book.id,
    baseLanguage,
    languages: book.languages,
    titleKey,
    ...(descriptionKey !== undefined && { descriptionKey }),
    ...(cover && { cover }),
    ...(coverAddress !== undefined && { coverAddress }),
    ...about,
    texts: Object.fromEntries(
      [...book.locales].map(([language, texts]) => [
        language,
        Object.fromEntries(Object.entries(texts).filter(([name]) => shown.includes(name))),
      ]),
    ),
    file,
  };
}

/** `load` is what the app reads a book with: a build and the app leave out the same ones. */
export function makeLibrary(
  folders: readonly string[],
  load: typeof loadCatalogue,
  { apart = false } = {},
): Library {
  const read = readFolders(folders);
  const catalogue = load(read.stories, read.locales, read.images);
  const files: Library['files'] = new Map();
  const books = catalogue.books.map((book) =>
    published(
      book,
      catalogue.paths.get(book.id) as string,
      read,
      files,
      apart ? PUT_APART : IN_THE_APP,
    ),
  );
  return {
    data: { books, broken: catalogue.broken, skipped: catalogue.skipped },
    files,
    sources: read.sources,
    broken: catalogue.broken.map((folder) => {
      const at = Object.keys(read.stories).find((path) =>
        path.endsWith(`/stories/${folder}/story.json`),
      );
      const { id } = Object(at && read.stories[at]) as { id?: unknown };
      return {
        folder,
        ...(typeof id === 'string' && { id }),
        why: catalogue.reasons.get(folder) as string,
      };
    }),
  };
}

const MODULE = 'virtual:bivio/library';

/**
 * What the server reads to know which books there are, whether each takes contributions, and which of
 * the drafts may be published (`worker/books.ts`): it decides, not what a browser says.
 */
export function indexOf(
  books: readonly BookCard[],
  drafts: readonly BookCard[],
  ready: (id: string) => boolean,
  broken: BookIndex['broken'] = [],
): BookIndex {
  const twice = drafts.find(({ id }) => books.some((book) => book.id === id));
  if (twice) {
    throw new Error(`The book "${twice.id}" is both among the stories and among the drafts`);
  }
  const entry = (card: BookCard) => ({ id: card.id, opinions: !forChildren(card.audience), card });
  return {
    format: FORMAT,
    books: [
      ...books.map(entry),
      ...drafts.map((card) => ({ ...entry(card), draft: { ready: ready(card.id) } })),
    ],
    broken,
  };
}

/** What a hosting without the server answers: every book is as the app has it. */
const NO_DIFFERENCES = JSON.stringify({
  format: FORMAT,
  add: [],
  hide: [],
} satisfies Differences);

/**
 * The reader of books, brought through Vite: the file of the configuration cannot import the engine,
 * whose sources only Vite reads.
 */
export async function bookReader(): Promise<typeof loadCatalogue> {
  const path = fileURLToPath(new URL('../src/books/catalogue.ts', import.meta.url));
  const { module } = await runnerImport<typeof import('../src/books/catalogue.ts')>(path);
  return module.loadCatalogue;
}

/** Whether a book passes what CI asks of those in `stories`. */
async function storyCheck(): Promise<(folder: string) => boolean> {
  const path = fileURLToPath(new URL('../../../packages/story-check/src/run.ts', import.meta.url));
  const { module } =
    await runnerImport<typeof import('../../../packages/story-check/src/run.ts')>(path);
  return (folder) => {
    const lines: string[] = [];
    const passed =
      module.run(['--strict', '--min-coverage', '100', folder], folder, (line) =>
        lines.push(line),
      ) === 0;
    console.log(passed ? lines.at(-1) : `${lines.join('\n')}\nIt cannot be published as it is.`);
    return passed;
  };
}

const TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

export interface LibraryOptions {
  /** Whether the files of the books are part of the output: not those of the service worker. */
  publish?: boolean;
  /**
   * A folder of books that wait: their files are put where only the server gives them, and nothing
   * of them is in the app or in any other file. Only for a site with the server in front.
   */
  apart?: string | undefined;
}

/** Gives the cards as `virtual:bivio/library`, and the files of the books to the build. */
export function libraryPlugin(
  folders: readonly string[],
  { publish = true, apart }: LibraryOptions = {},
): Plugin {
  const roots = folders.map((folder) => resolve(folder));
  let made: Promise<Library> | undefined;
  const library = () => (made ??= bookReader().then((load) => makeLibrary(roots, load)));
  return {
    name: 'bivio-library',
    buildStart: () => {
      made = undefined;
    },
    resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
    async load(id) {
      if (id !== `\0${MODULE}`) {
        return undefined;
      }
      const { data, sources } = await library();
      sources.forEach((file) => this.addWatchFile(file));
      return `export default ${JSON.stringify(data)};`;
    },
    async generateBundle() {
      if (publish) {
        const { data, files, broken } = await library();
        const waiting =
          apart === undefined ? null : makeLibrary([apart], await bookReader(), { apart: true });
        waiting?.broken.forEach(({ folder, why }) =>
          this.warn(
            `${folder} cannot be read as a book: it is left out, even of the moderation page. ${why}`,
          ),
        );
        const passes = waiting?.data.books.length ? await storyCheck() : () => false;
        const index = indexOf(
          data.books,
          waiting?.data.books ?? [],
          (id) => passes(join(apart as string, id)),
          [
            ...broken.map((one) => ({ ...one, draft: false })),
            ...(waiting?.broken ?? []).map((one) => ({ ...one, draft: true })),
          ],
        );
        const all: [string, string | Buffer][] = [
          ...files,
          ...(waiting?.files ?? []),
          [INDEX, JSON.stringify(index)],
          [DIFFERENCES, NO_DIFFERENCES],
        ];
        for (const [fileName, source] of all) {
          this.emitFile({ type: 'asset', fileName, source });
        }
      }
    },
    // The development server has no build: it serves the same files from memory.
    configureServer(server) {
      server.watcher.add(roots);
      server.watcher.on('all', (_event, file) => {
        if (roots.some((root) => file.startsWith(`${root}${sep}`))) {
          made = undefined;
          const module = server.moduleGraph.getModuleById(`\0${MODULE}`);
          if (module) {
            server.moduleGraph.invalidateModule(module);
          }
          server.ws.send({ type: 'full-reload' });
        }
      });
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname.slice(1);
        library().then(({ files }) => {
          const content = path === DIFFERENCES ? NO_DIFFERENCES : files.get(path);
          if (content === undefined) {
            next();
            return;
          }
          response.setHeader('content-type', TYPES[path.slice(path.lastIndexOf('.'))] as string);
          response.end(content);
        }, next);
      });
    },
  };
}
