/** Changes applied to a draft state: a private copy that only the reducer holds. */
import { holds } from './conditions';
import { lookup, quantityOf } from './lookup';
import type { Effect, Story } from './schema';
import type { GameState, Passage } from './state';
import { hasCome, momentOf } from './time';

export function addOnce(list: string[], name: string): void {
  if (!list.includes(name)) {
    list.push(name);
  }
}

/** Records a way gone, unless it has been recorded before. */
export function addPassage(passages: Passage[], passage: Passage): void {
  if (!passages.some((known) => known.every((part, i) => part === passage[i]))) {
    passages.push(passage);
  }
}

/** Sets a stat, kept within the bounds the story declares. */
export function setStat(story: Story, draft: GameState, name: string, value: number): void {
  const { min, max } = lookup(story.stats, name);
  draft.stats[name] = Math.max(min, Math.min(value, max ?? value));
}

function changeItem(story: Story, draft: GameState, item: string, by: number): void {
  const { max } = lookup(story.items, item);
  const total = quantityOf(draft.inventory, item) + by;
  const quantity = Math.min(total, max ?? total);
  if (quantity > 0) {
    draft.inventory[item] = quantity;
  } else {
    draft.inventory = Object.fromEntries(
      Object.entries(draft.inventory).filter(([name]) => name !== item),
    );
  }
}

function advanceTime(story: Story, draft: GameState, slots: number): void {
  const perDay = story.calendar?.slots.length;
  if (!draft.calendar || !perDay) {
    return;
  }
  const total = draft.calendar.slot + slots;
  draft.calendar.day += Math.floor(total / perDay);
  draft.calendar.slot = total % perDay;
}

/** Applies a list of effects: the rules of their conditions are on `effect` in the schema. */
export function applyEffects(story: Story, draft: GameState, effects: Effect[]): void {
  const due = effects.filter((effect) => !effect.when || holds(story, draft, effect.when));
  for (const effect of due) {
    switch (effect.type) {
      case 'changeStat':
        setStat(story, draft, effect.stat, lookup(draft.stats, effect.stat) + effect.by);
        break;
      case 'setStat':
        setStat(story, draft, effect.stat, effect.value);
        break;
      case 'addItem':
        changeItem(story, draft, effect.item, effect.quantity);
        break;
      case 'removeItem':
        changeItem(story, draft, effect.item, -effect.quantity);
        break;
      case 'addKeyword':
        addOnce(draft.keywords, effect.keyword);
        break;
      case 'removeKeyword':
        draft.keywords = draft.keywords.filter((name) => name !== effect.keyword);
        break;
      case 'discoverSecret':
        addOnce(draft.memory.secrets, effect.secret);
        break;
      case 'advanceTime':
        advanceTime(story, draft, effect.slots);
        break;
      case 'advanceTo':
        if (draft.calendar && !hasCome(story, draft.calendar, effect)) {
          draft.calendar = momentOf(story, effect);
        }
        break;
    }
  }
}
