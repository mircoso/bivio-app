/** What of the story may be put in front of the reader. */
import { lookup } from './lookup';
import type { Condition, Story } from './schema';
import type { GameState } from './state';

/**
 * Whether a condition can be put in front of the reader as it is. Hidden stats and keywords never
 * can; sections, endings and secrets only once found. Everything else always can: visible stats,
 * days, time slots, numbers of endings and items. The engine does not record which items have been
 * seen, so an author who wants to keep one secret hides the choice with `ifLocked: "hide"`.
 */
export function isKnownToReader(story: Story, state: GameState, condition: Condition): boolean {
  switch (condition.type) {
    case 'all':
    case 'any':
      return condition.of.every((inner) => isKnownToReader(story, state, inner));
    case 'not':
      return isKnownToReader(story, state, condition.condition);
    case 'stat':
      return !lookup(story.stats, condition.stat).hidden;
    case 'item':
    case 'day':
    case 'timeSlot':
    case 'endingsReached':
    case 'firstVisit':
    case 'firstVisitEver':
      return true;
    case 'keyword':
      return false;
    case 'visited':
      return state.memory.visited.includes(condition.section);
    case 'endingReached':
    case 'lastEnding':
      return state.memory.endings.includes(condition.ending);
    case 'secretDiscovered':
      return state.memory.secrets.includes(condition.secret);
  }
}
