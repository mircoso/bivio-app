// @vitest-environment node
import { readFileSync } from 'node:fs';
import { IMAGE_EXTENSIONS } from '@bivio/engine/check';
import { describe, expect, it } from 'vitest';
import { PAGE_COLOURS } from '../build/colours';
import { appHead } from '../build/pages';
import { assetFileNames, isStoryPicture, KEPT_OFFLINE } from '../build/stories';

describe('the files of a build', () => {
  it('names a picture of a book after its content only', () => {
    const picture = { originalFileNames: ['../../stories/some-book/images/scene-wolf.svg'] };

    expect(assetFileNames(picture)).toBe('assets/img/[hash][extname]');
  });

  it('leaves the other names readable', () => {
    const font = { originalFileNames: ['../../node_modules/@fontsource/a-font/files/a.woff2'] };

    expect(assetFileNames(font)).toBe('assets/[name]-[hash][extname]');
    expect(assetFileNames({ originalFileNames: [] })).toBe('assets/[name]-[hash][extname]');
  });

  it('knows a picture of a book on every system', () => {
    expect(isStoryPicture('C:\\work\\stories\\some-book\\images\\gate.svg')).toBe(true);
    expect(isStoryPicture('/work/stories/some-book/images/gate.svg')).toBe(true);
    expect(isStoryPicture('/work/apps/web/public/favicon.svg')).toBe(false);
  });
});

describe('the types of picture', () => {
  /** The extensions listed between the braces that follow the given text. */
  const listed = (text: string, after: string) => {
    const from = text.indexOf('{', text.indexOf(after) + after.length - 1);
    return text.slice(from + 1, text.indexOf('}', from)).split(',');
  };

  it('are the same for story-check and for the build, in the same case', () => {
    const books = readFileSync(new URL('../src/books/index.ts', import.meta.url), 'utf8');

    expect(listed(books, '/images/*.')).toEqual([...IMAGE_EXTENSIONS]);
  });

  it('are all kept for reading offline', () => {
    const kept = listed(KEPT_OFFLINE, '**/*.');

    expect(kept).toEqual(expect.arrayContaining([...IMAGE_EXTENSIONS]));
    expect(kept.filter((extension) => extension !== extension.toLowerCase())).toEqual([]);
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
