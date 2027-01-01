/**
 * Looks for a situation in which every choice of a section would be locked. Each thing the
 * conditions ask about is taken as free to vary by itself, so the check errs on the side of
 * reporting.
 */
import { within } from '../conditions';
import type { Condition, Story } from '../schema';
import { finding, type CheckFinding } from './findings';
import { conditionsOfChoice } from './walk';

const MAX_ASSIGNMENTS = 65_536;

/** The values to try for each thing the conditions ask about. */
type Domains = Map<string, number[]>;
type Values = Map<string, number>;

type Bounds = { atLeast?: number | undefined; atMost?: number | undefined };

/**
 * Where a range starts to hold and where it stops. A condition cannot change between two such
 * values, so trying them, with the minimum, tries every case.
 */
const starts = ({ atLeast, atMost }: Bounds) => [
  ...(atLeast === undefined ? [] : [atLeast]),
  ...(atMost === undefined ? [] : [atMost + 1]),
];

/** A condition about one thing, as opposed to a combination of conditions. */
type Atom = Exclude<Condition, { type: 'all' | 'any' | 'not' }>;

function variableOf(atom: Atom): string {
  switch (atom.type) {
    case 'stat':
      return `stat ${atom.stat}`;
    case 'item':
      return `item ${atom.item}`;
    case 'keyword':
      return `keyword ${atom.keyword}`;
    case 'visited':
      return `visited ${atom.section}`;
    case 'endingReached':
      return `ending ${atom.ending}`;
    case 'lastEnding':
      return `last ending ${atom.ending}`;
    case 'secretDiscovered':
      return `secret ${atom.secret}`;
    case 'endingsReached':
      return 'endings';
    case 'firstVisit':
    case 'firstVisitEver':
      // One thing with three values: seen in this game, new to it, new to every game.
      return 'arrival';
    case 'day':
      return 'day';
    case 'timeSlot':
      return 'slot';
  }
}

/** The values worth trying for an atom, and the bounds of what it asks about. */
function valuesFor(story: Story, atom: Atom): { values: number[]; min: number; max?: number } {
  switch (atom.type) {
    case 'stat': {
      const { min = 0, max } = story.stats[atom.stat] ?? {};
      return { values: starts(atom), min, ...(max !== undefined && { max }) };
    }
    case 'item':
    case 'endingsReached':
      return { values: [atom.atLeast], min: 0 };
    case 'firstVisit':
    case 'firstVisitEver':
      return { values: [1, 2], min: 0 };
    case 'day':
      return { values: starts(atom), min: 1 };
    case 'timeSlot':
      return { values: [...(story.calendar?.slots.keys() ?? [])], min: 0 };
    case 'keyword':
    case 'visited':
    case 'endingReached':
    case 'lastEnding':
    case 'secretDiscovered':
      return { values: [1], min: 0 };
  }
}

function collect(story: Story, condition: Condition, domains: Domains): void {
  if (condition.type === 'all' || condition.type === 'any') {
    condition.of.forEach((inner) => collect(story, inner, domains));
  } else if (condition.type === 'not') {
    collect(story, condition.condition, domains);
  } else {
    const { values, min, max = Number.MAX_SAFE_INTEGER } = valuesFor(story, condition);
    const name = variableOf(condition);
    const all = new Set([...(domains.get(name) ?? [min]), ...values]);
    domains.set(
      name,
      [...all].filter((value) => value >= min && value <= max),
    );
  }
}

function holdsWith(story: Story, condition: Condition, values: Values): boolean {
  switch (condition.type) {
    case 'all':
      return condition.of.every((inner) => holdsWith(story, inner, values));
    case 'any':
      return condition.of.some((inner) => holdsWith(story, inner, values));
    case 'not':
      return !holdsWith(story, condition.condition, values);
    default: {
      const value = values.get(variableOf(condition)) ?? 0;
      switch (condition.type) {
        case 'stat':
        case 'day':
          return within(value, condition);
        case 'item':
        case 'endingsReached':
          return value >= condition.atLeast;
        case 'timeSlot':
          return story.calendar?.slots[value]?.id === condition.slot;
        case 'firstVisit':
          return value >= 1;
        case 'firstVisitEver':
          return value === 2;
        default:
          return value === 1;
      }
    }
  }
}

function search(story: Story, conditions: Condition[]): 'open' | 'locked' | 'unverified' {
  const domains: Domains = new Map();
  conditions.forEach((condition) => collect(story, condition, domains));
  const variables = [...domains];
  const indexes = variables.map(() => 0);

  for (let tried = 0; tried < MAX_ASSIGNMENTS; tried += 1) {
    const values: Values = new Map(
      variables.map(([name, domain], i) => [name, domain[indexes[i] ?? 0] ?? 0]),
    );
    if (!conditions.some((condition) => holdsWith(story, condition, values))) {
      return 'locked';
    }
    // The next assignment, counting with one digit for each variable.
    let digit = 0;
    while (digit < variables.length && indexes[digit] === (variables[digit]?.[1].length ?? 0) - 1) {
      indexes[digit] = 0;
      digit += 1;
    }
    if (digit === variables.length) {
      return 'open';
    }
    indexes[digit] = (indexes[digit] ?? 0) + 1;
  }
  return 'unverified';
}

export function choiceFindings(story: Story): CheckFinding[] {
  return Object.entries(story.sections).flatMap(([name, section]) => {
    if (section.type !== 'choices') {
      return [];
    }
    const conditions = section.choices.flatMap((choice): Condition[] => {
      const both = conditionsOfChoice(choice);
      return both.length > 0 ? [{ type: 'all', of: both }] : [];
    });
    if (conditions.length < section.choices.length) {
      return [];
    }
    const result = search(story, conditions);
    if (result === 'open') {
      return [];
    }
    const code = result === 'locked' ? 'no-open-choice' : 'open-choice-unverified';
    return [finding(code, `sections.${name}`)];
  });
}
