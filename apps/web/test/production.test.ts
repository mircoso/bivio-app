// @vitest-environment node
/**
 * The production build, made once for the whole run: two builds at the same time refuse each other,
 * so every test that asks something of what is published is here.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AD_POLICY } from '../build/ads';
import { problems, renderNotices, type Notice } from '../build/notices';
import type { BookIndex } from '../src/books/shared';
import { ADS } from '../src/support/ads';

const app = fileURLToPath(new URL('..', import.meta.url));
const repository = join(app, '../..');

const work = mkdtempSync(join(tmpdir(), 'bivio-production-'));
const output = join(work, 'dist');
const shippedFile = join(work, 'shipped.json');
/** The same with books that wait, as the official site is built. */
const withWaiting = join(work, 'with-waiting');
const awaiting = fileURLToPath(new URL('../e2e/awaiting', import.meta.url));

beforeAll(() => {
  // A process of its own: the build must not be the one Vitest is configured for.
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' };
  delete env.VITEST;
  delete env.BIVIO_E2E_BOOKS;
  delete env.BIVIO_AWAITING;
  // The variable of the runs with adverts switched on: what is published must not heed it.
  env.BIVIO_ADS = 'house';
  const make = (into: string, more: NodeJS.ProcessEnv = {}) =>
    execFileSync(process.execPath, ['build/third-party.ts', '--out', shippedFile, '--keep', into], {
      cwd: app,
      env: { ...env, ...more },
      stdio: 'pipe',
    });
  make(withWaiting, { BIVIO_AWAITING: awaiting });
  make(output);
}, 480_000);

afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));

describe('the notices of the production build', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const shipped = () => JSON.parse(readFileSync(shippedFile, 'utf8')) as Notice[];
  const listed = () => JSON.parse(read('../src/about/third-party.json')) as Notice[];

  it('name everything it carries, the service worker and the fonts included', () => {
    expect(shipped().map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        'react',
        'zod',
        'i18next',
        'workbox-precaching',
        '@fontsource-variable/literata',
        '@fontsource/alegreya-sans',
      ]),
    );
    expect(problems(shipped(), listed())).toEqual([]);
  });

  it('have the full text of every licence, and are written out in the repository', () => {
    expect(shipped().filter(({ text }) => text.trim() === '')).toEqual([]);
    expect(listed()).toEqual(shipped());
    expect(read('../../../THIRD-PARTY-NOTICES.md')).toBe(renderNotices(listed()));
  });
});

type Texts = Record<string, string>;

const json = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;
const listedIn = (folder: string) => (existsSync(folder) ? readdirSync(folder) : []);

/** The book folders under a folder of the repository, with the texts of each language. */
function booksUnder(folder: string) {
  const root = join(repository, folder);
  return listedIn(root)
    .map((name) => ({ name, at: join(root, name) }))
    .filter(({ at }) => existsSync(join(at, 'story.json')))
    .map(({ name, at }) => ({
      name,
      at,
      story: json<{ id: string; titleKey: string }>(join(at, 'story.json')),
      locales: listedIn(join(at, 'locales'))
        .filter((file) => file.endsWith('.json'))
        .map((file) => json<Texts>(join(at, 'locales', file))),
    }));
}

/** How many texts of a language are looked for. */
const SAMPLE = 60;

/** What would tell that a book is in a build: its name, its titles, its pictures, its words. */
function tracesOf(book: ReturnType<typeof booksUnder>[number], published: Set<string>): string[] {
  const titles = book.locales.map((texts) => texts[book.story.titleKey] ?? '');
  const words = book.locales.flatMap((texts) => {
    const long = Object.values(texts).filter((text) => text.length >= 25 && !published.has(text));
    return long.filter((_, index) => index % Math.ceil(long.length / SAMPLE) === 0);
  });
  const images = join(book.at, 'images');
  const pictures = listedIn(images)
    .filter((file) => !file.endsWith('.md') && statSync(join(images, file)).isFile())
    .flatMap((file) => {
      const content = readFileSync(join(images, file));
      // The name the build would give it, and for a drawing its longest line.
      const hashed = createHash('sha256').update(content).digest('base64url').slice(0, 12);
      const lines = extname(file) === '.svg' ? content.toString('utf8').split(/\r?\n/) : [];
      const longest = lines.sort((a, b) => b.length - a.length)[0]?.trim();
      return [`${hashed}${extname(file)}`, ...(longest ? [longest] : [])];
    });
  return [book.name, book.story.id, ...titles, ...words, ...pictures].filter(Boolean);
}

/** Every file under a folder, however deep. */
const filesUnder = (folder: string) =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((file) => file.isFile())
        .map((file) => join(file.parentPath, file.name))
    : [];

const digest = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

describe('what is published', () => {
  /** The name and the content of every file of the build. */
  const published = () =>
    readdirSync(output, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => `${file.name}\n${readFileSync(join(file.parentPath, file.name), 'utf8')}`)
      .join('\n');
  const found = (all: string, trace: string) =>
    all.includes(trace) || all.includes(JSON.stringify(trace).slice(1, -1));

  it('has nothing of any book still being written', () => {
    const books = booksUnder('stories');
    const shared = new Set(books.flatMap((book) => book.locales.flatMap(Object.values<string>)));
    const all = published();

    const leaked = booksUnder('drafts').flatMap((draft) =>
      tracesOf(draft, shared)
        .filter((trace) => found(all, trace))
        .map((trace) => `${draft.name}: ${trace.slice(0, 80)}`),
    );

    expect(leaked).toEqual([]);
  });

  // By content, so that a copy is found under any name, pictures included.
  it('has no file of any book still being written, whatever it is called', () => {
    const built = new Set(filesUnder(output).map(digest));
    const shared = new Set(booksUnder('stories').flatMap(({ at }) => filesUnder(at).map(digest)));

    const leaked = booksUnder('drafts').flatMap(({ at }) =>
      filesUnder(at).filter((file) => built.has(digest(file)) && !shared.has(digest(file))),
    );

    expect(leaked).toEqual([]);
  });

  // Or finding nothing would mean nothing.
  it('has the pictures of the books that are published, found the same way', () => {
    const built = new Set(filesUnder(output).map(digest));
    const pictures = booksUnder('stories').flatMap(({ at }) =>
      filesUnder(join(at, 'images')).filter((file) => !file.endsWith('.md')),
    );

    expect(pictures.length).toBeGreaterThan(0);
    expect(pictures.filter((file) => !built.has(digest(file)))).toEqual([]);
  });

  it('has the books that are published, found the same way', () => {
    const all = published();

    for (const book of booksUnder('stories')) {
      for (const title of book.locales.map((texts) => texts[book.story.titleKey] as string)) {
        expect(found(all, title), title).toBe(true);
      }
    }
  });
});

describe('the build of the official site, with books that wait', () => {
  const APART = 'new-books/';
  /** Every file by its address. */
  const filesOf = (folder: string) =>
    new Map(
      filesUnder(folder).map((file) => [
        relative(folder, file).replaceAll('\\', '/'),
        digest(file),
      ]),
    );

  it('is the same, byte for byte, but for where the server answers', () => {
    const outside = (folder: string) =>
      [...filesOf(folder)].filter(([file]) => !file.startsWith(APART)).sort();

    expect(outside(withWaiting).length).toBeGreaterThan(50);
    expect(outside(withWaiting)).toEqual(outside(output));
  });

  it('has them there, each file with its book in the address', () => {
    const there = [...filesOf(withWaiting).keys()].filter((file) => file.startsWith(APART)).sort();
    const own = (id: string) =>
      ['[\\w-]+\\.json', 'cover/[\\w-]+\\.svg', 'img/[\\w-]+\\.svg'].map((file) =>
        expect.stringMatching(new RegExp(`^${APART}${id}/${file}$`)),
      );

    expect(there).toHaveLength(8);
    expect(there).toEqual(
      expect.arrayContaining([
        ...own('cellar-door'),
        ...own('loose-thread'),
        `${APART}index.json`,
        `${APART}shelf.json`,
      ]),
    );
  });

  it('says to the server which of them pass the checks of a published book', () => {
    const { books } = json<BookIndex>(join(withWaiting, APART, 'index.json'));

    expect(books.flatMap(({ id, draft }) => (draft ? [[id, draft.ready]] : []))).toEqual([
      ['cellar-door', true],
      ['loose-thread', false],
    ]);
  });

  it('says the same to everyone who asks a hosting without the server: nothing', () => {
    expect(filesOf(withWaiting).get(`${APART}shelf.json`)).toBe(
      filesOf(output).get(`${APART}shelf.json`),
    );
    expect([...filesOf(output).keys()].filter((file) => file.startsWith(APART)).sort()).toEqual([
      `${APART}index.json`,
      `${APART}shelf.json`,
    ]);
  });
});

describe('the adverts in the production build', () => {
  const all = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? all(join(folder, entry.name)) : [join(folder, entry.name)],
    );

  it.runIf(ADS.provider === 'none')('are not in it at all while they are switched off', () => {
    const code = all(output).filter((file) => ['.js', '.css', '.html'].includes(extname(file)));
    expect(code.length).toBeGreaterThan(0);
    for (const file of code) {
      const text = readFileSync(file, 'utf8');
      for (const mark of [
        ...['ad-slot', 'ad-label', 'ad-unit', 'ad-beside', 'onAdvertShown', 'Pubblicit' + 'à:'],
        ...['googlesyndication', 'googlefc', 'adsbygoogle', 'AdSense', 'ca-pub-'],
      ]) {
        expect(text, `${mark} in ${file}`).not.toContain(mark);
      }
    }
    expect(all(output).filter((file) => /HouseAd/.test(file))).toEqual([]);
  });

  it.runIf(ADS.provider === 'none')('leave the headers as they are written, byte for byte', () => {
    expect(readFileSync(join(output, '_headers'))).toEqual(
      readFileSync(join(app, 'public/_headers')),
    );
  });

  it.runIf(ADS.provider === 'adsense')('come with the policy that lets them in', () => {
    expect(readFileSync(join(output, '_headers'), 'utf8')).toContain(AD_POLICY);
  });

  it.runIf(ADS.provider === 'house')('draw theirs from a file of its own when switched on', () => {
    const assets = all(output).filter((file) => /HouseAd-.*\.js$/.test(file));
    expect(assets).toHaveLength(1);
  });
});

describe('the privacy page in the production build', () => {
  const read = (file: string) => readFileSync(join(output, file), 'utf8');

  it('is there in both languages, with the opinions, and kept with the app', () => {
    for (const [file, language] of [
      ['privacy.html', 'it'],
      ['privacy-en.html', 'en'],
    ] as const) {
      expect(read(file)).toContain(`<html lang="${language}">`);
      expect(read(file)).toContain('mailto:mircoso@mircoso.com');
      expect(read(file)).not.toContain('<script');
      expect(read('sw.js')).toContain(`"url":"${file}"`);
    }
    expect(read('privacy.html')).toContain('database Cloudflare');
  });
});

describe('the moderation page in the production build', () => {
  const page = () => readFileSync(join(output, 'moderation.html'), 'utf8');
  const kept = () =>
    [...readFileSync(join(output, 'sw.js'), 'utf8').matchAll(/"url":"([^"]+)"/g)].map(
      ([, url]) => url as string,
    );
  /** What only that page is made of. */
  const own = () =>
    readdirSync(join(output, 'assets'))
      .filter((name) => name.startsWith('moderation-'))
      .map((name) => `assets/${name}`);

  it('asks not to be indexed, and is linked from nothing of the app', () => {
    expect(page()).toContain('<meta name="robots" content="noindex, nofollow"');
    // The worker of the page knows its address, not to answer in its place.
    const others = filesUnder(output).filter(
      (file) =>
        ['.js', '.html', '.webmanifest'].includes(extname(file)) &&
        !/moderation[^/\\]*$/.test(file) &&
        !file.endsWith('sw.js'),
    );
    expect(others.length).toBeGreaterThan(0);
    for (const file of others) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /moderazione|api\/moderation|moderation\./,
      );
    }
  });

  it('is not among what is kept on the device, nor is what it alone is made of', () => {
    expect(
      own()
        .map((file) => extname(file))
        .sort(),
    ).toEqual(['.css', '.js']);
    expect(kept()).toContain('index.html');
    expect(kept().filter((url) => url.includes('moderation'))).toEqual([]);
  });

  it('has nothing in it that counts visits, or that a strict policy would refuse', () => {
    const files = [...page().matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map(
      ([, path]) => path as string,
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(join(output, file), 'utf8'), file).not.toContain('goatcounter.com/count');
    }
    expect(page()).not.toMatch(/<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/);
  });
});
