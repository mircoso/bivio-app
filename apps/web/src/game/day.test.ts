import { describe, expect, it, vi } from 'vitest';
import { bookText } from '../books/catalogue';
import { voyage, voyageBook } from '../testing/chapters';
import { dayWords, isNameShared } from './day';

const calendarOf = (calendar: object) => {
  const book = voyageBook({ calendar: { slots: voyage.calendar.slots, ...calendar } });
  return { story: book.story, text: bookText(book, 'it') };
};
const dayNames = ['day.mon', 'day.tue'];

describe('what a day is called', () => {
  it('is nothing of its own, a name that comes back, a date, or both', () => {
    const called = (calendar: object, ...days: number[]) => {
      const { story, text } = calendarOf(calendar);
      return days.map((day) => dayWords(story, day, text));
    };

    expect(called({}, 1)).toEqual([null]);
    expect(called({ dayNames }, 1, 2, 3)).toEqual(['Lunedì', 'Martedì', 'Lunedì']);
    // Over the end of a year, and over the days on which the clocks change.
    expect(called({ startDate: '2026-12-31' }, 1, 2, 200)).toEqual([
      'giovedì 31 dicembre',
      'venerdì 1 gennaio',
      'domenica 18 luglio',
    ]);
    expect(called({ startDate: '2026-12-31', dayNames }, 2)).toEqual(['Martedì, 1 gennaio']);
  });

  // The date of a day is that of the book, wherever it is read.
  it('is the same west of Greenwich', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(new Date('2026-12-31').getDate()).toBe(30);
    const { story, text } = calendarOf({ startDate: '2026-12-31' });
    const said = dayWords(story, 1, text);
    vi.unstubAllEnvs();

    expect(said).toBe('giovedì 31 dicembre');
  });

  it('is not enough to tell a day once the names have begun again, without a date', () => {
    const shared = (calendar: object, day: number, now: number) =>
      isNameShared(calendarOf(calendar).story, day, now);

    expect(shared({ dayNames }, 2, 1)).toBe(false);
    expect(shared({ dayNames }, 3, 1)).toBe(true);
    // On the second Monday, "not after Monday" would be read as today.
    expect(shared({ dayNames }, 1, 3)).toBe(true);
    expect(shared({ dayNames, startDate: '2026-12-31' }, 1, 3)).toBe(false);
    expect(shared({}, 9, 9)).toBe(false);
  });
});
