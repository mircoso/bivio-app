/** The moments of the calendar, and the thresholds on them. */
import type { Story, TimeTrigger } from './schema';

export type Moment = { day: number; slot: number };

/** The thresholds on the calendar of a story, in the order they are served. */
export const timeTriggersOf = (story: Story): TimeTrigger[] => story.calendar?.triggers ?? [];

/** The place among the slots of a day of the one a threshold names; the first if it names none. */
export const slotOf = (story: Story, { atLeast }: TimeTrigger): number =>
  atLeast.slot === undefined
    ? 0
    : (story.calendar?.slots.findIndex(({ id }) => id === atLeast.slot) ?? 0);

/** Whether the moment of a threshold has come, or has passed. */
export function isDue(story: Story, now: Moment | null, trigger: TimeTrigger): boolean {
  const { day } = trigger.atLeast;
  return now !== null && (now.day > day || (now.day === day && now.slot >= slotOf(story, trigger)));
}
