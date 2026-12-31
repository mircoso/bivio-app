/** Where a book stands on the shelf: the order its author gives it and when it was published. */
import { describe, expect, it } from 'vitest';
import { readAbout } from './about';
import { StoryFormatError } from './errors';
import { parseStory } from './parse';
import { choice, choices, ending, rawStory } from './testing/story';

const book = (extra: Record<string, unknown> = {}) =>
  rawStory({ start: choices([choice('go', 'end')]), end: ending('victory') }, extra);

const refused = (extra: Record<string, unknown>) => {
  try {
    parseStory(book(extra));
    return false;
  } catch (error) {
    return error instanceof StoryFormatError;
  }
};

describe('the place of a book on the shelf', () => {
  it('is optional, and taken when given', () => {
    expect(parseStory(book())).not.toHaveProperty('order');
    expect(parseStory(book())).not.toHaveProperty('published');
    const given = { order: 3, published: '2026-12-31' };
    expect(parseStory(book(given))).toMatchObject(given);
    expect(readAbout(given)).toEqual(given);
  });

  it.each([0, -1, 1.5, '2', null])('is a whole number from 1: %j is refused', (order) => {
    expect(refused({ order })).toBe(true);
    expect(readAbout({ order })).not.toHaveProperty('order');
  });

  it.each(['31/12/2026', '2026-13-01', '2026-02-30', '2026-12-31T10:00:00Z', 2026])(
    'is published on a day written as 2026-12-31: %j is refused',
    (published) => {
      expect(refused({ published })).toBe(true);
      expect(readAbout({ published })).not.toHaveProperty('published');
    },
  );
});
