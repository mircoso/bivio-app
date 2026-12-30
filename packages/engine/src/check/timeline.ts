/**
 * Which moments of the calendar the rules of a story can tell apart. Time only moves forward one
 * slot at a time, so two moments are the same when, now and after any number of slots, every
 * condition about time gives the same answer in both.
 */
import { within } from '../conditions';
import type { Condition, Story } from '../schema';

type Calendar = { day: number; slot: number };

const isAboutTime = (condition: Condition): boolean => {
  switch (condition.type) {
    case 'day':
    case 'timeSlot':
      return true;
    case 'not':
      return isAboutTime(condition.condition);
    case 'all':
    case 'any':
      return condition.of.every(isAboutTime);
    default:
      return false;
  }
};

/** The largest parts of a condition that depend on time alone. */
function timeParts(condition: Condition): Condition[] {
  if (isAboutTime(condition)) {
    return [condition];
  }
  if (condition.type === 'all' || condition.type === 'any') {
    return condition.of.flatMap(timeParts);
  }
  return condition.type === 'not' ? timeParts(condition.condition) : [];
}

function holdsAt(story: Story, condition: Condition, { day, slot }: Calendar): boolean {
  switch (condition.type) {
    case 'day':
      return within(day, condition);
    case 'timeSlot':
      return story.calendar?.slots[slot]?.id === condition.slot;
    case 'not':
      return !holdsAt(story, condition.condition, { day, slot });
    case 'all':
      return condition.of.every((inner) => holdsAt(story, inner, { day, slot }));
    case 'any':
      return condition.of.some((inner) => holdsAt(story, inner, { day, slot }));
    default:
      return false;
  }
}

/** The first day from which the day conditions of a story no longer change their answers. */
function lastDay(conditions: Condition[]): number {
  return conditions.reduce((latest, condition) => {
    if (condition.type === 'day') {
      return Math.max(latest, condition.atLeast ?? 1, (condition.atMost ?? 0) + 1);
    }
    if (condition.type === 'not') {
      return Math.max(latest, lastDay([condition.condition]));
    }
    return condition.type === 'all' || condition.type === 'any'
      ? Math.max(latest, lastDay(condition.of))
      : latest;
  }, 1);
}

/** Maps each moment to the earliest one the rules cannot tell from it. */
export function timeline(story: Story, conditions: Condition[]): (calendar: Calendar) => Calendar {
  const slots = story.calendar?.slots.length ?? 0;
  const days = lastDay(conditions);
  const parts = conditions.flatMap(timeParts);
  // The days from the last one on repeat it, so these are all the moments there are.
  const moments = Array.from({ length: days * slots }, (_, i) => ({
    day: Math.floor(i / slots) + 1,
    slot: i % slots,
  }));
  const next = moments.map((_, i) => (i + 1 < moments.length ? i + 1 : (days - 1) * slots));

  // Partition refinement: split apart the moments that answer differently, then those that lead
  // to moments already apart, until nothing changes.
  const number = (keys: string[]) => {
    const found = [...new Set(keys)];
    return keys.map((key) => found.indexOf(key));
  };
  let classes = number(
    moments.map((moment) => parts.map((part) => Number(holdsAt(story, part, moment))).join('')),
  );
  for (;;) {
    const split = number(classes.map((own, i) => `${own} ${classes[next[i] as number]}`));
    if (new Set(split).size === new Set(classes).size) {
      break;
    }
    classes = split;
  }

  return ({ day, slot }) => {
    const index = (Math.min(day, days) - 1) * slots + slot;
    return moments[classes.indexOf(classes[index] as number)] as Calendar;
  };
}
