import { beforeEach, describe, expect, it } from 'vitest';
import { leaveWord, takeWord, type Word } from './goingOn';

const word = { language: 'en', uncounted: true, invited: false, pointed: false };

beforeEach(() => window.history.replaceState(null, '', '/#/book/grown'));

describe('the word a page leaves to the one loaded in its place', () => {
  it('is taken once, at the same address', () => {
    leaveWord(word);
    expect(window.location.hash).toBe('#/book/grown');
    expect(takeWord()).toEqual(word);
    // A reader who loads the page again is another visit.
    expect(takeWord()).toBeNull();
    expect(window.history.state).toBeNull();
  });

  it('is not there when nobody left one', () => {
    expect(takeWord()).toBeNull();
    for (const state of ['words', 3, { other: true }]) {
      window.history.replaceState(state, '');
      expect(takeWord()).toBeNull();
      expect(window.history.state).toEqual(state);
    }
  });

  it.each([
    ['a number', 5],
    ['nothing', null],
    ['an empty one', {}],
    ['a language that is a number', { ...word, language: 5 }],
    ['a language that is an object', { ...word, language: { code: 'en' } }],
    ['a number for a yes', { ...word, invited: 1 }],
    ['a text for a yes', { ...word, uncounted: 'x' }],
    ['nothing for a no', { ...word, pointed: undefined }],
  ])('that is not one is taken away, and not believed: %s', (_name, made) => {
    leaveWord(made as Word);
    expect(takeWord()).toBeNull();
    expect(window.history.state).toBeNull();
  });
});
