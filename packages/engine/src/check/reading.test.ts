/** The reading time a book declares against what its walkthroughs read. */
import { describe, expect, it } from 'vitest';
import { choice, choices, ending } from '../testing/story';
import { reviewStory } from './index';

type Json = Record<string, unknown>;

const book = (extra: Json = {}): Json => ({
  formatVersion: 1,
  id: 'sample',
  baseLanguage: 'it',
  titleKey: 'story.title',
  start: 'start',
  endings: { victory: { titleKey: 'ending.victory' } },
  sections: { start: choices([choice('go', 'end')]), end: ending('victory') },
  ...extra,
});

const words = (count: number) => Array.from({ length: count }, () => 'e').join(' ');
/** 598 words on the first page, 1 on its choice and 601 on the last: 1200 read. */
const texts = {
  'story.title': 'Titolo',
  'ending.victory': 'Vittoria',
  'choice.go': words(1),
  'start.text': words(598),
  'end.text': words(601),
};
const story = (extra: Json) =>
  book({
    ...extra,
    sections: {
      start: choices([choice('go', 'end')], { textKey: 'start.text' }),
      end: ending('victory', { textKey: 'end.text' }),
    },
  });

const walkthroughs = {
  walkthroughs: [{ name: 'the way', actions: ['go'], reach: { ending: 'victory' } }],
};

const review = (extra: Json, walks: unknown = walkthroughs) =>
  reviewStory({ story: story(extra), locales: { it: texts }, walkthroughs: walks });

const about = (extra: Json) =>
  review(extra)
    .findings.filter(({ code }) => code === 'reading-time')
    .map(({ details }) => details);

describe('the reading time', () => {
  it('is estimated from the words the walkthroughs read, at the pace of the reader', () => {
    expect(review({}).report?.reading).toEqual({ words: 1200, minutes: 6, wordsPerMinute: 200 });
    expect(review({ audience: { minAge: 10 } }).report?.reading?.wordsPerMinute).toBe(130);
    expect(review({ audience: { minAge: 6 } }).report?.reading?.minutes).toBe(20);
    expect(review({ letters: 'capitals' }).report?.reading?.wordsPerMinute).toBe(60);
  });

  it('takes the walkthrough in the middle', () => {
    const walk = walkthroughs.walkthroughs[0];
    const stopped = { name: 'no step', actions: [], reach: { section: 'start' } };
    const three = { walkthroughs: [walk, walk, stopped] };

    expect(review({}, three).report?.reading?.words).toBe(1200);
  });

  it('is not estimated without walkthroughs', () => {
    const none = reviewStory({ story: story({}), locales: { it: texts } });

    expect(none.report?.reading).toBeNull();
  });

  it('is told when what the book declares is far from it', () => {
    expect(about({ readingMinutes: 3 })).toEqual([]);
    expect(about({ readingMinutes: 12 })).toEqual([]);
    expect(about({ readingMinutes: 2 })).toEqual([
      { declared: '2', estimate: '6', wordsPerMinute: '200' },
    ]);
    expect(about({ readingMinutes: 13 })).toHaveLength(1);
    expect(about({})).toEqual([]);
  });
});
