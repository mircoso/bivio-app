import { remembers } from './chapters';
import { lookup, quantityOf } from './lookup';
import type { Condition, Story } from './schema';
import type { GameState } from './state';

type Bounds = { atLeast?: number | undefined; atMost?: number | undefined };

export const within = (value: number, { atLeast, atMost }: Bounds) =>
  (atLeast === undefined || value >= atLeast) && (atMost === undefined || value <= atMost);

export function holds(story: Story, state: GameState, condition: Condition): boolean {
  switch (condition.type) {
    case 'all':
      return condition.of.every((inner) => holds(story, state, inner));
    case 'any':
      return condition.of.some((inner) => holds(story, state, inner));
    case 'not':
      return !holds(story, state, condition.condition);
    case 'stat':
      return within(lookup(state.stats, condition.stat), condition);
    case 'item':
      return quantityOf(state.inventory, condition.item) >= condition.atLeast;
    case 'keyword':
      return state.keywords.includes(condition.keyword);
    case 'visited':
      return (
        state.visited.includes(condition.section) &&
        remembers(story, condition.section, state.sectionId)
      );
    case 'firstVisit':
      return state.arrival?.firstInRun ?? false;
    case 'firstVisitEver':
      return state.arrival?.firstEver ?? false;
    case 'endingReached':
      return state.memory.endings.includes(condition.ending);
    case 'endingsReached': {
      const known = state.memory.endings.filter((name) => Object.hasOwn(story.endings, name));
      return known.length >= condition.atLeast;
    }
    case 'lastEnding':
      return state.memory.endings.at(-1) === condition.ending;
    case 'secretDiscovered':
      return state.memory.secrets.includes(condition.secret);
    case 'day':
      return state.calendar !== null && within(state.calendar.day, condition);
    case 'timeSlot':
      return (
        state.calendar !== null && story.calendar?.slots[state.calendar.slot]?.id === condition.slot
      );
  }
}
