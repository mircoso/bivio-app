/**
 * What a book calls its days: by a name, by their date, or by nothing but their number. The words
 * are of the book, in its language.
 */
import type { Story } from '@bivio/engine';
import type { BookText } from '../books/catalogue';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The name of a day, its date, or both; null where the book only counts its days. */
export function dayWords(story: Story, day: number, text: BookText): string | null {
  const { dayNames, startDate } = story.calendar ?? {};
  const named = dayNames?.[(day - 1) % dayNames.length];
  if (named === undefined && startDate === undefined) {
    return null;
  }
  const date =
    startDate !== undefined &&
    new Intl.DateTimeFormat(text.language, {
      // The names of the book take the place of those of the week.
      ...(named === undefined && { weekday: 'long' }),
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(Date.parse(startDate) + (day - 1) * DAY_MS);
  return [named !== undefined && text(named), date].filter(Boolean).join(', ');
}

/**
 * Whether the name of a day may be that of another one the reader thinks of: names without a date
 * that have begun again by that day, or by the one they are at.
 */
export function isNameShared(story: Story, day: number, now: number): boolean {
  const { dayNames, startDate } = story.calendar ?? {};
  return dayNames !== undefined && startDate === undefined && Math.max(day, now) > dayNames.length;
}
