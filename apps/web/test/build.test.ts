// @vitest-environment node
import { IMAGE_EXTENSIONS } from '@bivio/engine/check';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAGE_COLOURS } from '../build/colours';
import { appHead } from '../build/pages';
import {
  bookFolders,
  contributionsOf,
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
  const transform = appHead('bivio').transformIndexHtml as unknown as () => { attrs: object }[];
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
    expect(tags).toContainEqual({ name: 'apple-mobile-web-app-title', content: 'bivio' });
    expect(tags).toContainEqual({
      rel: 'apple-touch-icon',
      href: './icons/apple-touch-icon.png',
    });
  });
});

describe('the list of the books for the server', () => {
  const stories = fileURLToPath(new URL('../../../stories', import.meta.url));
  const emitted = async (publish: boolean) => {
    const files = new Map<string, string>();
    const plugin = libraryPlugin([stories], { publish });
    const bundle = plugin.generateBundle as unknown as (this: object) => Promise<void>;
    await bundle.call({
      emitFile: (file: { fileName: string; source: string }) =>
        files.set(file.fileName, file.source),
    });
    return files;
  };

  it('is part of the published build, and says of each book only whether it takes opinions', async () => {
    const list = JSON.parse((await emitted(true)).get('known-books.json') ?? 'null') as Record<
      string,
      unknown
    >;

    expect(list['glasshouse-night']).toBe(true);
    expect(Object.values(list).every((open) => typeof open === 'boolean')).toBe(true);
    // Not one of the files the app keeps on the device.
    expect(KEPT_OFFLINE).not.toContain('json');
  });

  it('closes the books for young children', () => {
    const books = [
      { id: 'any' },
      { id: 'six', audience: { minAge: 6 } },
      { id: 'nine', audience: { minAge: 9 } },
      { id: 'ten', audience: { minAge: 10 } },
    ];

    expect(contributionsOf(books)).toEqual({ any: true, six: false, nine: false, ten: true });
  });

  it('is not part of the worker of the page', async () => {
    expect([...(await emitted(false)).keys()]).toEqual([]);
  });
});
