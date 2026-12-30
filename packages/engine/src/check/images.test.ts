/** The pictures of a book: what the format accepts and what the check asks of the files. */
import { describe, expect, it } from 'vitest';
import { choice, choices, ending } from '../testing/story';
import { parseStory } from '../parse';
import type { CheckFinding } from './findings';
import { checkStory, MAX_IMAGE_BYTES, MAX_TOTAL_IMAGE_BYTES } from './index';

type Json = Record<string, unknown>;

const image = (file: string, altKey = `alt.${file}`) => ({ src: `images/${file}`, altKey });

function book(extra: Json = {}, sectionExtra: Json = {}): Json {
  return {
    formatVersion: 1,
    id: 'sample',
    baseLanguage: 'it',
    titleKey: 'story.title',
    start: 'start',
    endings: { victory: { titleKey: 'ending.victory' } },
    sections: {
      start: choices([choice('go', 'end')], sectionExtra),
      end: ending('victory'),
    },
    ...extra,
  };
}

const texts = {
  'story.title': 'Titolo',
  'ending.victory': 'Vittoria',
  'choice.go': 'Vai',
  'section.text': 'Testo',
};

interface Source {
  files?: Record<string, number>;
  it?: Record<string, string>;
  en?: Record<string, string>;
}

function check(story: Json, { files, it = texts, en }: Source = {}): CheckFinding[] {
  return checkStory({
    story,
    locales: { it, ...(en && { en }) },
    ...(files && { files }),
  });
}

const summary = (findings: CheckFinding[]) =>
  findings.map(({ code, level, location }) => [code, level, location.path, location.language]);

const illustrated = () => book({ cover: image('cover.svg') }, { image: image('one.png') });
const alts = { 'alt.cover.svg': 'Copertina', 'alt.one.png': 'Una porta' };

describe('the format of the pictures', () => {
  it('takes a cover for the book and a picture for a section, each with its alternative text', () => {
    const story = parseStory(illustrated());

    expect(story.cover).toEqual({ src: 'images/cover.svg', altKey: 'alt.cover.svg' });
    expect(story.sections.start?.image).toEqual({ src: 'images/one.png', altKey: 'alt.one.png' });
    expect(story.sections.end?.image).toBeUndefined();
  });

  it.each([
    'cover.svg',
    'images/../story.json',
    'images/sub/cover.svg',
    '/images/cover.svg',
    'https://example.org/cover.svg',
    'images\\cover.svg',
    'images/.hidden.svg',
  ])('refuses a file that is not directly in the images folder: %s', (src) => {
    expect(() => parseStory(book({ cover: { src, altKey: 'alt' } }))).toThrow();
  });

  it('refuses a picture without the key of its alternative text', () => {
    expect(() => parseStory(book({ cover: { src: 'images/cover.svg' } }))).toThrow();
  });
});

describe('the alternative text of a picture', () => {
  it('is asked for in every language', () => {
    const findings = check(illustrated(), {
      it: { ...texts, ...alts },
      en: { ...texts, 'alt.cover.svg': 'Cover' },
      files: { 'images/cover.svg': 10, 'images/one.png': 10 },
    });

    expect(summary(findings)).toEqual([
      ['key-set-mismatch', 'error', 'alt.one.png', 'en'],
      ['missing-text-key', 'error', 'alt.one.png', 'en'],
    ]);
    expect(findings[1]?.details).toEqual({ usedAt: 'sections.start.image.altKey' });
  });

  it('cannot be left empty', () => {
    const findings = check(illustrated(), {
      it: { ...texts, ...alts, 'alt.cover.svg': ' ' },
      files: { 'images/cover.svg': 10, 'images/one.png': 10 },
    });

    expect(summary(findings)).toEqual([['blank-text', 'error', 'alt.cover.svg', 'it']]);
  });
});

describe('the files of the pictures', () => {
  const source = { ...texts, ...alts };

  it('are accepted when each declared one is there, up to the limit', () => {
    const findings = check(illustrated(), {
      it: source,
      files: { 'images/cover.svg': MAX_IMAGE_BYTES, 'images/one.png': 1 },
    });

    expect(findings).toEqual([]);
  });

  it('must be there', () => {
    const findings = check(illustrated(), { it: source, files: { 'images/Cover.svg': 10 } });

    expect(summary(findings)).toEqual([
      ['missing-image', 'error', 'cover.src', undefined],
      ['missing-image', 'error', 'sections.start.image.src', undefined],
      ['unused-image', 'warning', 'images/Cover.svg', undefined],
    ]);
    expect(findings[0]?.details).toEqual({ file: 'images/cover.svg' });
  });

  it('must be of a type browsers show', () => {
    const story = book({ cover: image('cover.bmp') });

    const findings = check(story, {
      it: { ...texts, 'alt.cover.bmp': 'Copertina' },
      files: { 'images/cover.bmp': 10 },
    });

    expect(summary(findings)).toEqual([
      ['unsupported-image-type', 'error', 'cover.src', undefined],
    ]);
  });

  it('accept the usual types', () => {
    for (const name of ['a.svg', 'b.png', 'c.jpg', 'd.jpeg', 'e.webp', 'Big-Name.svg']) {
      const findings = check(book({ cover: image(name) }), {
        it: { ...texts, [`alt.${name}`]: 'x' },
        files: { [`images/${name}`]: 10 },
      });
      expect(findings, name).toEqual([]);
    }
  });

  // The build takes pictures by their extension, and on most systems case counts.
  it.each(['f.SVG', 'g.Svg', 'h.PNG'])('must have the extension in lower case: %s', (name) => {
    const findings = check(book({ cover: image(name) }), {
      it: { ...texts, [`alt.${name}`]: 'x' },
      files: { [`images/${name}`]: 10 },
    });

    expect(summary(findings)).toEqual([
      ['unsupported-image-type', 'error', 'cover.src', undefined],
    ]);
  });

  it('must not be empty', () => {
    const findings = check(illustrated(), {
      it: source,
      files: { 'images/cover.svg': 0, 'images/one.png': 10 },
    });

    expect(summary(findings)).toEqual([['empty-image', 'error', 'cover.src', undefined]]);
    expect(findings[0]?.details).toEqual({ file: 'images/cover.svg' });
  });

  it('must not be too heavy', () => {
    const findings = check(illustrated(), {
      it: source,
      files: { 'images/cover.svg': MAX_IMAGE_BYTES + 1, 'images/one.png': 10 },
    });

    expect(summary(findings)).toEqual([['image-too-large', 'error', 'cover.src', undefined]]);
    expect(findings[0]?.details).toEqual({
      file: 'images/cover.svg',
      size: String(MAX_IMAGE_BYTES + 1),
      max: String(MAX_IMAGE_BYTES),
    });
  });

  it('are reported once, however many sections show them', () => {
    const shared = image('one.png');
    const story = book({ cover: shared }, { image: shared });

    const findings = check(story, { it: { ...texts, 'alt.one.png': 'Una porta' }, files: {} });

    expect(summary(findings)).toEqual([['missing-image', 'error', 'cover.src', undefined]]);
  });

  it('that nothing shows are pointed out, notes about them apart', () => {
    const findings = check(book(), {
      files: { 'images/left-over.png': 10, 'images/README.md': 10 },
    });

    expect(summary(findings)).toEqual([
      ['unused-image', 'warning', 'images/left-over.png', undefined],
    ]);
  });

  it('are not looked for when the caller does not list them', () => {
    expect(check(illustrated(), { it: source })).toEqual([]);
  });

  it('are checked also when the story has other errors in its links', () => {
    const story = book({ cover: image('cover.svg'), start: 'nowhere' });

    const findings = check(story, { it: { ...texts, ...alts }, files: {} });

    expect(findings.map((found) => found.code)).toContain('missing-image');
  });
});

describe('the weight of a book', () => {
  const half = MAX_TOTAL_IMAGE_BYTES / 2;
  const weigh = (cover: number, one: number) =>
    summary(
      check(illustrated(), {
        it: { ...texts, ...alts },
        files: { 'images/cover.svg': cover, 'images/one.png': one, 'images/README.md': 1000 },
      }),
    ).filter(([code]) => code === 'heavy-pictures');

  it('is told when its pictures together pass the measure, notes left out', () => {
    expect(weigh(half, half)).toEqual([]);
    expect(weigh(half, half + 1)).toEqual([['heavy-pictures', 'warning', 'images', undefined]]);
  });
});
