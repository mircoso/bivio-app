/** The moments of the calendar, and the thresholds on them. */
import type { Story, TimeTrigger } from './schema';

export type Moment = { day: number; slot: number };

/** The thresholds on the calendar of a story, in the order they are served. */
export const timeTriggersOf = (story: Story): TimeTrigger[] => story.calendar?.triggers ?? [];

/** A moment as a story writes it. */
export type WrittenMoment = TimeTrigger['atLeast'];

/** A written moment by the place of its slot in the day; the first if it names none. */
export const momentOf = (story: Story, { day, slot }: WrittenMoment): Moment => ({
  day,
  slot: slot === undefined ? 0 : (story.calendar?.slots.findIndex(({ id }) => id === slot) ?? 0),
});

/** Whether a moment has come, or has passed. */
export function hasCome(story: Story, now: Moment, written: WrittenMoment): boolean {
  const { day, slot } = momentOf(story, written);
  return now.day > day || (now.day === day && now.slot >= slot);
}

/** Whether the moment of a threshold has come, or has passed. */
export const isDue = (story: Story, now: Moment | null, { atLeast }: TimeTrigger): boolean =>
  now !== null && hasCome(story, now, atLeast);
