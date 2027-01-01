// @vitest-environment node
import { IMAGE_EXTENSIONS } from '@bivio/engine/check';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAGE_COLOURS } from '../build/colours';
import { appHead } from '../build/pages';
import { compare } from '../scripts/check-books';
import type { BookIndex } from '../src/books/shared';
import { cardOf } from './worker/index-of';
import {
  bookFolders,
  indexOf,
  KEPT_OFFLINE,
  libraryPlugin,
  PICTURE_EXTENSIONS,
} from '../build/library';

describe('the types of picture', () => {
  it('are the same for story-check and for the build, in the same case', () => {
    expect(PICTURE_EXTENSIONS).toEqual([...IMAGE_EXTENSIONS]);
  });

  it('are all kept for reading offline', () => {
    const kept = KEPT_OFFLINE.slice(KEPT_OFFLINE.indexOf('{') + 1, -1).split(',');

    expect(kept).toEqual(expect.arrayContaining([...IMAGE_EXTENSIONS]));
    expect(kept.filter((extension) => extension !== extension.toLowerCase())).toEqual([]);
  });
});

// Whether or not there is a draft at the moment.
describe('the books being written', () => {
  const drafts = join('repository', 'drafts');

  it.each(['development', 'e2e'])('are read in a build for %s', (mode) => {
    expect(bookFolders(mode, 'repository')).toContain(drafts);
  });

  it.each(['production', 'staging'])('are left out of a build for %s', (mode) => {
    expect(bookFolders(mode, 'repository')).toEqual([join('repository', 'stories')]);
  });
});

describe('the head of the page', () => {
  const transform = appHead('Bivio').transformIndexHtml as unknown as () => { attrs: object }[];
  const tags = transform().map((tag) => tag.attrs);

  it('gives the colour of the browser bar by day and by night', () => {
    expect(tags).toContainEqual({
      name: 'theme-color',
      media: '(prefers-color-scheme: light)',
      content: PAGE_COLOURS.light,
    });
    expect(tags).toContainEqual({
      name: 'theme-color',
      media: '(prefers-color-scheme: dark)',
      content: PAGE_COLOURS.dark,
    });
  });

  it('gives iOS its icon and the name under it', () => {
    expect(tags).toContainEqual({ name: 'apple-mobile-web-app-title', content: 'Bivio' });
    expect(tags).toContainEqual({
      rel: 'apple-touch-icon',
      href: './icons/apple-touch-icon.png',
    });
  });
});

describe('the list of the books for the server', () => {
  const stories = fileURLToPath(new URL('../../../stories', import.meta.url));
  const warned: string[] = [];
  const emitted = async (publish: boolean, apart?: string, folder = stories) => {
    const files = new Map<string, string>();
    const plugin = libraryPlugin([folder], { publish, ...(apart !== undefined && { apart }) });
    const bundle = plugin.generateBundle as unknown as (this: object) => Promise<void>;
    await bundle.call({
      emitFile: (file: { fileName: string; source: string }) =>
        files.set(file.fileName, file.source),
      warn: (text: string) => warned.push(text),
    });
    return files;
  };
  const card = (id: string, minAge?: number) => ({
    ...cardOf(id),
    ...(minAge !== undefined && { audience: { minAge } }),
  });

  it('is where only the server reads it, with what a hosting without one answers', async () => {
    const files = await emitted(true);
    const { books } = JSON.parse(files.get('new-books/index.json') ?? '') as BookIndex;

    expect(books).toContainEqual(expect.objectContaining({ id: 'glasshouse-night' }));
    expect(books.filter(({ draft }) => draft)).toEqual([]);
    expect(JSON.parse(files.get('new-books/shelf.json') ?? '')).toEqual({
      format: 1,
      add: [],
      hide: [],
    });
    // Not one of the files the app keeps on the device.
    expect(KEPT_OFFLINE).not.toContain('json');
  });

  it('closes the books for young children', () => {
    const { books } = indexOf(
      [card('any'), card('six', 6), card('ten', 10)],
      [card('nine', 9)],
      () => true,
    );

    expect(books.map(({ id, opinions }) => [id, opinions])).toEqual([
      ['any', true],
      ['six', false],
      ['ten', true],
      ['nine', false],
    ]);
  });

  it('says which drafts may be published', () => {
    const { books } = indexOf([card('a')], [card('b'), card('c')], (id) => id === 'c');

    expect(books.map(({ draft }) => draft)).toEqual([undefined, { ready: false }, { ready: true }]);
  });

  // From the folder to the word that stops the publication, as `npm run deploy` goes.
  it('names a draft that cannot be read, which published stops the deploy and waiting does not', async () => {
    const drafts = mkdtempSync(join(tmpdir(), 'bivio-drafts-'));
    const file = join(drafts, 'cellar-door', 'story.json');
    cpSync(fileURLToPath(new URL('../e2e/awaiting/cellar-door', import.meta.url)), dirname(file), {
      recursive: true,
    });
    const { titleKey, ...untitled } = JSON.parse(readFileSync(file, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(titleKey).toBeDefined();
    writeFileSync(file, JSON.stringify(untitled));

    const files = await emitted(true, drafts).finally(() => rmSync(drafts, { recursive: true }));
    const index = JSON.parse(files.get('new-books/index.json') ?? '') as BookIndex;

    expect(index.broken).toEqual([
      {
        folder: 'cellar-door',
        id: 'cellar-door',
        why: expect.stringContaining('titleKey'),
        draft: true,
      },
    ]);
    expect(warned).toEqual([expect.stringMatching(/cellar-door[^]*titleKey/)]);
    const row = { id: 'cellar-door', state: 'public' } as const;
    expect(compare(index, [row]).problems).toHaveLength(1);
    expect(compare(index, [])).toEqual({ problems: [], notices: [expect.any(String)] });
  });

  // A folder of stories/ is for everyone without anything said of it: the deploy must hear of it.
  it('names a folder of stories/ that cannot be read, which stops the deploy', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bivio-stories-'));
    mkdirSync(join(root, 'torn'));
    writeFileSync(join(root, 'torn', 'story.json'), JSON.stringify({ id: 'torn' }));

    const files = await emitted(true, undefined, root).finally(() =>
      rmSync(root, { recursive: true }),
    );
    const index = JSON.parse(files.get('new-books/index.json') ?? '') as BookIndex;

    expect(index.broken).toEqual([
      { folder: 'torn', id: 'torn', why: expect.stringContaining('titleKey'), draft: false },
    ]);
    expect(compare(index, []).problems).toEqual([expect.stringContaining('stories/torn')]);
  });

  it('is not made of a book that is in both places', () => {
    expect(() => indexOf([card('a')], [card('a')], () => true)).toThrow('"a" is both');
  });

  it('is not part of the worker of the page', async () => {
    expect([...(await emitted(false)).keys()]).toEqual([]);
  });
});
