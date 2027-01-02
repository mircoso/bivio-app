/** Which pages that are read may have an advert, one reason at a time. */
import type { GameState } from '@bivio/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../books/catalogue';
import { adsense } from '../support/adsense';
import { adInPage, mayHave, pacing } from './adPlaces';

const book = {
  id: 'grown',
  story: {
    audience: { minAge: 16 },
    sections: {
      ways: { type: 'choices' },
      check: { type: 'check' },
      input: { type: 'input' },
      combat: { type: 'combat' },
      end: { type: 'ending' },
    },
  },
} as unknown as Book;
const LONG = Array.from({ length: 6 }, () => Array(50).fill('lungo').join(' '));

/** Where the advert of a page goes, when it is the turn of one. */
function at(sectionId: string) {
  pacing.reset();
  for (const id of ['one', 'two', 'three']) {
    pacing.place({}, id, () => null);
  }
  return adInPage(book, { sectionId } as GameState, LONG);
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?ads=adsense');
  vi.spyOn(adsense, 'state').mockReturnValue('ready');
});
afterEach(() => {
  pacing.reset();
  vi.restoreAllMocks();
  for (const name of ['doNotTrack', 'globalPrivacyControl']) {
    Reflect.deleteProperty(navigator, name);
  }
  window.history.replaceState(null, '', '/');
});

describe('a long page whose turn it is', () => {
  it('has one in the middle when it is of choices', () => {
    expect(at('ways')).toBe(3);
  });

  it.each(['check', 'input', 'combat', 'end'])('has none when it is of another kind: %s', (id) => {
    expect(at(id)).toBeNull();
  });

  it('has none once the network has gone, with the script already there', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(at('ways')).toBeNull();
  });
});

describe('a browser that asks not to be tracked', () => {
  it.each<[string, Partial<Navigator> & { globalPrivacyControl?: boolean }]>([
    ['Do Not Track', { doNotTrack: '1' }],
    ['Global Privacy Control', { globalPrivacyControl: true }],
  ])('has no place for an advert anywhere: %s', (_name, says) => {
    expect(mayHave(book, 'book')).toBe(true);
    for (const [name, value] of Object.entries(says)) {
      Object.defineProperty(navigator, name, { configurable: true, value });
    }
    for (const place of ['book', 'page', 'ending'] as const) {
      expect(mayHave(book, place), place).toBe(false);
    }
    expect(at('ways')).toBeNull();
  });
});
