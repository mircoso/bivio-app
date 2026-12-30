/** What a book says of itself to whoever chooses it, and how it asks to be shown. */
import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import { GENRES } from './genres';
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

describe('the genres, the age and the layout of a book', () => {
  it('are all optional: a book without them is read as before', () => {
    const story = parseStory(book());

    expect(story).not.toHaveProperty('genres');
    expect(story).not.toHaveProperty('audience');
    expect(story).not.toHaveProperty('layout');
  });

  it('are taken when given', () => {
    const story = parseStory(
      book({ genres: ['mystery', 'humour'], audience: { minAge: 6 }, layout: 'picture' }),
    );

    expect(story.genres).toEqual(['mystery', 'humour']);
    expect(story.audience).toEqual({ minAge: 6 });
    expect(story.layout).toBe('picture');
  });

  it('knows the genres of the list only, each one once', () => {
    expect(GENRES).toContain('fairy-tale');
    expect(issues(book({ genres: [...GENRES] }))).toEqual([]);
    expect(issues(book({ genres: ['western'] }))).toEqual(['genres.0']);
    expect(issues(book({ genres: [] }))).toEqual(['genres']);
    expect(issues(book({ genres: ['humour', 'humour'] }))).toEqual(['genres']);
  });

  it.each([2, 19, 6.5, '6'])('refuses the age %s', (minAge) => {
    expect(issues(book({ audience: { minAge } }))).toEqual(['audience.minAge']);
  });

  it('refuses a layout it does not know, and other keys of the audience', () => {
    expect(issues(book({ layout: 'comic' }))).toEqual(['layout']);
    expect(issues(book({ audience: { minAge: 6, maxAge: 9 } }))).toEqual(['audience']);
  });
});
