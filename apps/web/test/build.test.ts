// @vitest-environment node
import { IMAGE_EXTENSIONS } from '@bivio/engine/check';
import { describe, expect, it } from 'vitest';
import { PAGE_COLOURS } from '../build/colours';
import { appHead } from '../build/pages';
import { KEPT_OFFLINE, PICTURE_EXTENSIONS } from '../build/library';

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
