/** Mood themes and titles of places: what the format takes and what the checker refuses. */
import { describe, expect, it } from 'vitest';
import { contrast } from '../colour';
import { parseStory } from '../parse';
import { choice, choices, ending } from '../testing/story';
import { checkStory } from './index';

type Json = Record<string, unknown>;

const day = {
  paper: '#edf0ea',
  leaf: '#f9fbf7',
  ink: '#17262a',
  soft: '#46585b',
  way: '#1d5f74',
  mark: '#7a4a06',
  rule: '#b7c4bc',
};
const night = {
  paper: '#111b1d',
  leaf: '#1a2729',
  ink: '#e3eae4',
  soft: '#a8bbb6',
  way: '#8ecfdf',
  mark: '#ebbb66',
  rule: '#3a4c4e',
};

function book(extra: Json): Json {
  return {
    formatVersion: 1,
    id: 'sample',
    baseLanguage: 'it',
    titleKey: 'story.title',
    start: 'start',
    endings: { victory: { titleKey: 'ending.victory' } },
    moods: ['calm'],
    sections: {
      start: choices([choice('go', 'end')], { mood: 'calm', titleKey: 'place.door' }),
      end: ending('victory'),
    },
    ...extra,
  };
}

const texts = {
  'story.title': 'T',
  'section.text': 'S',
  'choice.go': 'G',
  'ending.victory': 'V',
};
const all = { ...texts, 'place.door': 'Door' };
const check = (story: Json, locale: Record<string, string> = all) =>
  checkStory({ story, locales: { it: locale } });

describe('contrast', () => {
  it.each([
    ['#000000', '#ffffff', 21],
    ['#ffffff', '#FFFFFF', 1],
    ['#767676', '#ffffff', 4.54],
    ['#777777', '#ffffff', 4.48],
  ])('of %s on %s is %s', (one, other, ratio) => {
    expect(contrast(one, other)).toBeCloseTo(ratio, 2);
  });
});

describe('a mood theme', () => {
  it('that keeps every text readable is accepted', () => {
    const themes = { calm: { light: day, dark: night, type: 'sans' } };

    expect(check(book({ themes }))).toEqual([]);
  });

  it.each([
    ['ink', 'ink on paper'],
    ['soft', 'soft on paper'],
    ['mark', 'mark on leaf'],
    ['way', 'paper on way'],
  ])('is refused when its %s is too faint', (token, pair) => {
    const faint = { ...day, [token]: '#a0a8a8' };

    const findings = check(book({ themes: { calm: { light: faint, dark: night } } }));

    expect(findings).toContainEqual(
      expect.objectContaining({
        code: 'low-contrast',
        level: 'error',
        location: { path: 'themes.calm.light' },
        details: expect.objectContaining({ pair }),
      }),
    );
    expect(findings.every((found) => found.code === 'low-contrast')).toBe(true);
  });

  it('is checked in the dark too', () => {
    const themes = { calm: { light: day, dark: { ...night, ink: '#202a2a' } } };

    expect(check(book({ themes })).map((found) => found.location.path)).toContain(
      'themes.calm.dark',
    );
  });

  it.each([
    ['a colour that is not #rrggbb', { light: { ...day, ink: 'black' }, dark: night }],
    ['a missing colour', { light: { paper: '#ffffff' }, dark: night }],
    ['only one scheme', { light: day }],
    ['an unknown token', { light: { ...day, shadow: '#000000' }, dark: night }],
    ['an unknown type accent', { light: day, dark: night, type: 'gothic' }],
  ])('with %s is not a story', (_label, theme) => {
    expect(check(book({ themes: { calm: theme } })).map((found) => found.code)).toContain(
      'invalid-story',
    );
  });

  it('for a mood the story does not declare is a broken reference', () => {
    const themes = { storm: { light: day, dark: night } };

    expect(check(book({ themes }))).toContainEqual(
      expect.objectContaining({ code: 'broken-reference', location: { path: 'themes.storm' } }),
    );
  });
});

describe('the title of a place', () => {
  it('is asked for in every language', () => {
    expect(check(book({}), texts)).toEqual([
      expect.objectContaining({
        code: 'missing-text-key',
        details: { usedAt: 'sections.start.titleKey' },
      }),
    ]);
  });
});

describe('what a story lets the reader know of its endings', () => {
  it('is nothing unless it says so', () => {
    expect(parseStory(book({})).revealsEndingCount).toBe(false);
    expect(parseStory(book({ revealsEndingCount: true })).revealsEndingCount).toBe(true);
  });
});
