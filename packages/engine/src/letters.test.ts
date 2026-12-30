/** How a book asks for its letters, and how long one reading of it lasts. */
import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import { parseStory } from './parse';
import { choice, choices, ending, rawStory } from './testing/story';

const book = (extra: Record<string, unknown> = {}) =>
  rawStory({ start: choices([choice('go', 'end')]), end: ending('victory') }, extra);

const issues = (document: unknown): string[] => {
  try {
    parseStory(document);
    return [];
  } catch (error) {
    return (error as StoryFormatError).issues.map((issue) => issue.path);
  }
};

describe('the letters and the reading time of a book', () => {
  it('are optional', () => {
    const story = parseStory(book());

    expect(story).not.toHaveProperty('letters');
    expect(story).not.toHaveProperty('readingMinutes');
  });

  it('are taken when given', () => {
    const story = parseStory(book({ letters: 'capitals', readingMinutes: 240 }));

    expect(story.letters).toBe('capitals');
    expect(story.readingMinutes).toBe(240);
  });

  it('refuses letters it does not know', () => {
    expect(issues(book({ letters: 'runes' }))).toEqual(['letters']);
  });

  it.each([0, 1.5, 100000, '30'])('refuses a reading of %s minutes', (readingMinutes) => {
    expect(issues(book({ readingMinutes }))).toEqual(['readingMinutes']);
  });
});
