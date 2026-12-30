import type { Condition } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { bookText } from '../books/catalogue';
import { createI18n } from '../i18n';
import { sampleBook } from '../testing/book';
import { requirementText } from './requirement';

const book = sampleBook();

const words = (condition: Condition, language = 'en') =>
  requirementText(book.story, condition, createI18n(language), bookText(book, language));

const health = (bounds: object) => ({ type: 'stat' as const, stat: 'health', ...bounds });
const lamp = { type: 'item' as const, item: 'lamp', atLeast: 1 };

describe('what a locked way asks for, in words', () => {
  it.each<[Condition, string]>([
    [health({ atLeast: 9 }), 'Health of at least 9'],
    [health({ atMost: 2 }), 'Health of 2 or less'],
    [health({ atLeast: 2, atMost: 4 }), 'Health between 2 and 4'],
    [lamp, 'EN Lampada'],
    [{ type: 'item', item: 'coin', atLeast: 3 }, 'EN Moneta × 3'],
    [{ type: 'not', condition: lamp }, 'not EN Lampada'],
    [{ type: 'visited', section: 'ledge' }, 'to have been somewhere else first'],
    [{ type: 'firstVisit' }, 'this to be your first time here'],
    [{ type: 'firstVisitEver' }, 'never to have been here in any game'],
    [{ type: 'not', condition: { type: 'firstVisit' } }, 'you to have been here before'],
    [{ type: 'not', condition: { type: 'firstVisitEver' } }, 'you to have been here in some game'],
    [{ type: 'endingReached', ending: 'home' }, 'to have reached the ending “EN A casa”'],
    [{ type: 'lastEnding', ending: 'home' }, 'your latest ending to be “EN A casa”'],
    [{ type: 'endingsReached', atLeast: 1 }, 'to have reached an ending'],
    [{ type: 'endingsReached', atLeast: 2 }, 'to have reached 2 different endings'],
    [{ type: 'secretDiscovered', secret: 'well' }, 'to have found “EN Il pozzo”'],
    [{ type: 'day', atLeast: 2 }, 'day 2 or later'],
    [{ type: 'day', atMost: 2 }, 'day 2 or earlier'],
    [{ type: 'day', atLeast: 2, atMost: 3 }, 'a day from 2 to 3'],
    [{ type: 'timeSlot', slot: 'night' }, 'the hour to be: EN Notte'],
    [{ type: 'all', of: [lamp, health({ atLeast: 3 })] }, 'EN Lampada and Health of at least 3'],
    [{ type: 'any', of: [lamp, health({ atLeast: 3 })] }, 'EN Lampada or Health of at least 3'],
  ])('%j reads “%s”', (condition, expected) => {
    expect(words(condition)).toBe(expected);
  });

  it('joins with the words of the interface, not of a language it only shows a book in', () => {
    // `qaa` is reserved for private use: no interface will ever be written in it.
    expect(words({ type: 'all', of: [lamp, lamp] }, 'qaa')).toBe('Lampada and Lampada');
  });

  it('says in Italian what a first visit asks, and its opposite', () => {
    expect(words({ type: 'firstVisit' }, 'it')).toBe('che sia la prima volta che vieni qui');
    expect(words({ type: 'not', condition: { type: 'firstVisit' } }, 'it')).toBe(
      'che non sia la prima volta che vieni qui',
    );
  });

  it('joins with the words of the language', () => {
    expect(words({ type: 'all', of: [lamp, lamp] }, 'it')).toBe('Lampada e Lampada');
  });
});
