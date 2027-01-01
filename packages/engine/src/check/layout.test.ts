/** What a book that asks for the picture layout owes its reader. */
import { describe, expect, it } from 'vitest';
import { choice, choices, ending } from '../testing/story';
import { BEGINNER_PAGE_CHARS, checkStory } from './index';

type Json = Record<string, unknown>;

const image = { src: 'images/one.svg', altKey: 'alt.one' };

function book(extra: Json, start: Json = {}, end: Json = {}): Json {
  return {
    formatVersion: 1,
    id: 'sample',
    baseLanguage: 'it',
    titleKey: 'story.title',
    start: 'start',
    endings: { victory: { titleKey: 'ending.victory' } },
    sections: {
      start: choices([choice('go', 'end')], start),
      end: ending('victory', end),
    },
    ...extra,
  };
}

const texts = (page = 'Testo breve.', more: Json = {}) => ({
  'story.title': 'Titolo',
  'ending.victory': 'Vittoria',
  'choice.go': 'Vai',
  'alt.one': 'Una porta',
  'section.text': page,
  ...more,
});

const check = (story: Json, locales: Json = { it: texts() }) =>
  checkStory({ story, locales: locales as Record<string, unknown> }).map(
    ({ code, level, location }) => [code, level, location.path, location.language],
  );

describe('a book in the picture layout', () => {
  it('has a picture on every section', () => {
    const missing = check(book({ layout: 'picture' }, { image }));

    expect(missing).toEqual([['missing-picture', 'error', 'sections.end.image', undefined]]);
    expect(check(book({ layout: 'picture' }, { image }, { image }))).toEqual([]);
  });

  it('asks nothing of a book without the layout', () => {
    const long = 'a'.repeat(BEGINNER_PAGE_CHARS + 1);

    expect(check(book({}, { image }, { image }), { it: texts(long) })).toEqual([]);
  });

  it('warns of a page too long for a beginning reader, in the language where it is', () => {
    const story = book({ layout: 'picture' }, { image }, { image });
    const limit = 'a'.repeat(BEGINNER_PAGE_CHARS);
    const long = `${limit}a`;

    expect(check(story, { it: texts(limit) })).toEqual([]);
    expect(check(story, { it: texts(limit), en: texts(long) })).toEqual([
      ['long-page', 'warning', 'sections.start', 'en'],
      ['long-page', 'warning', 'sections.end', 'en'],
    ]);
  });

  it('counts the fixed text and the longest of the conditional parts', () => {
    const body = [
      { textKey: 'part.fixed' },
      { textKey: 'part.one', when: { type: 'visited', section: 'start' } },
      { textKey: 'part.two', when: { type: 'visited', section: 'end' } },
    ];
    const story = book({ layout: 'picture' }, { image, textKey: undefined, body }, { image });
    const half = 'a'.repeat(Math.floor(BEGINNER_PAGE_CHARS / 2));
    // The third part can never be read, which is told elsewhere.
    const pages = (...of: Parameters<typeof check>) =>
      check(...of).filter(([code]) => code !== 'text-never-read');
    const parts = (one: string) => ({
      it: texts('breve', { 'part.fixed': half, 'part.one': one, 'part.two': half }),
    });

    expect(pages(story, parts(half))).toEqual([]);
    expect(pages(story, parts(`${half}aa`))).toEqual([
      ['long-page', 'warning', 'sections.start', 'it'],
    ]);
  });
});
