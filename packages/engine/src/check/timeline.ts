/**
 * Which moments of the calendar the rules of a story can tell apart. Time only moves forward, by
 * slots or up to a given moment, and whether that moment has come is one of the conditions here. So
 * two moments are the same when, now and after any number of slots, every condition about time
 * gives the same answer in both.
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
  const answers = moments.map((moment) =>
    parts.map((part) => Number(holdsAt(story, part, moment))).join(''),
  );

  // The last day comes round again. Partition refinement: split apart its slots that answer
  // differently, then those that lead to slots already apart, until nothing changes.
  const last = (days - 1) * slots;
  const number = (keys: string[]) => {
    const found = new Map([...new Set(keys)].map((key, i) => [key, i]));
    return keys.map((key) => found.get(key) as number);
  };
  let round = number(answers.slice(last));
  for (;;) {
    const split = number(round.map((own, i) => `${own} ${round[(i + 1) % slots]}`));
    if (new Set(split).size === new Set(round).size) {
      break;
    }
    round = split;
  }

  // Before it each moment leads to one already looked at: going backwards, two are the same when
  // they answer the same and lead to the same.
  const classes = [...Array.from({ length: last }, () => 0), ...round];
  const known = new Map<string, number>();
  const keyOf = (i: number, next: number) => `${answers[i]} ${classes[next]}`;
  round.forEach((own, i) => known.set(keyOf(last + i, last + ((i + 1) % slots)), own));
  for (let i = last - 1; i >= 0; i -= 1) {
    const key = keyOf(i, i + 1);
    const own = known.get(key) ?? known.size;
    known.set(key, own);
    classes[i] = own;
  }

  const earliest = new Map<number, Calendar>();
  classes.forEach((own, i) => {
    if (!earliest.has(own)) {
      earliest.set(own, moments[i] as Calendar);
    }
  });
  return ({ day, slot }) =>
    earliest.get(classes[(Math.min(day, days) - 1) * slots + slot] as number) as Calendar;
}
