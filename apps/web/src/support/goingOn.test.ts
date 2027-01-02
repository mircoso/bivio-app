import { beforeEach, describe, expect, it } from 'vitest';
import { leaveWord, takeWord } from './goingOn';

const word = { language: 'en', uncounted: true, invited: false };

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
});
