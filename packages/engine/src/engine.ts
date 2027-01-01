/**
 * The rules: a pure reducer over plain data. The same story, seed, memory and actions always
 * produce the same state.
 */
import { carryInto, chaptersOf, firstMoment, initialStats } from './chapters';
import { conditionsOf } from './check/walk';
import { holds, within } from './conditions';
import { addOnce, addPassage, applyEffects, setStat } from './effects';
import { EngineError } from './errors';
import { lookup } from './lookup';
import { emptyMemory, normaliseMemory } from './memory';
import { isKnownToReader } from './reader-view';
import { rollDice } from './rng';
import type { Check, Choice, CombatSection, Condition, Section, Story } from './schema';
import type { Action, AvailableAction, GameMemory, GameState } from './state';
import { readAnswer } from './text';
import { isDue, timeTriggersOf } from './time';

export interface NewGameOptions {
  seed: number;
  memory?: GameMemory;
}

export interface ChoiceView {
  id: string;
  textKey: string;
  available: boolean;
  /** The group of the choice, for those in one. */
  group?: string;
  /** For a locked choice: the text the author gave. */
  lockedTextKey?: string;
  /**
   * For a locked choice: the condition that does not hold, left out when it names a hidden stat, a
   * keyword, or a section, ending or secret not found yet. Items are always named, one the reader
   * has never carried included. The whole condition is in the story, for debugging.
   */
  requirement?: Condition;
}

export interface Engine {
  readonly story: Story;
  start(options: NewGameOptions): GameState;
  reduce(state: GameState, action: Action): GameState;
  /** Text keys of the current section, in reading order. */
  text(state: GameState): string[];
  /** Choices to show in the current section, hidden ones left out. */
  choices(state: GameState): ChoiceView[];
  /** Every action `reduce` accepts for this state. */
  actions(state: GameState): AvailableAction[];
  replay(options: NewGameOptions, actions: readonly Action[]): GameState;
}

function copyState(state: GameState): GameState {
  return {
    ...state,
    visited: [...state.visited],
    passages: [...state.passages],
    stats: { ...state.stats },
    inventory: { ...state.inventory },
    keywords: [...state.keywords],
    variables: { ...state.variables },
    calendar: state.calendar && { ...state.calendar },
    redirects: [...state.redirects],
    lastRoll: null,
    memory: normaliseMemory(state.memory),
  };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

function notAllowed(action: Action): never {
  throw new EngineError('action-not-allowed', `Action "${action.type}" is not possible here`);
}

export function createEngine(story: Story): Engine {
  return createEngineWith(story, rollDice);
}

/**
 * The engine with the dice given from outside: the checker uses it to try every outcome, and to see
 * the effects as they are applied: one list on leaving a section, one on entering the next. Not part
 * of the public API, since a game must depend only on its seed.
 */
export function createEngineWith(
  story: Story,
  rollDiceWith: typeof rollDice,
  apply: typeof applyEffects = applyEffects,
): Engine {
  const sectionOf = (state: GameState): Section => lookup(story.sections, state.sectionId);

  // Only then is what was new kept in the state: saves of other books stay as they were.
  const asksArrival = conditionsOf(story).some(
    ({ condition }) => condition.type === 'firstVisit' || condition.type === 'firstVisitEver',
  );

  const chapters = chaptersOf(story);

  const isShown = (state: GameState, { showWhen }: Choice) =>
    !showWhen || holds(story, state, showWhen);
  const isOpen = (state: GameState, choice: Choice) =>
    isShown(state, choice) && (!choice.when || holds(story, state, choice.when));

  /**
   * The target of the next threshold to serve: the rules are on `trigger` and `timeTrigger` in the
   * schema.
   */
  const dueRedirect = (draft: GameState, ignoredStat?: string): string | null => {
    for (const [name, { triggers }] of Object.entries(story.stats)) {
      if (name === ignoredStat) {
        continue;
      }
      const value = lookup(draft.stats, name);
      const due = triggers.find(
        (trigger) =>
          within(value, trigger) &&
          chapters.works(trigger.to, draft.sectionId) &&
          trigger.to !== draft.sectionId &&
          !draft.redirects.includes(trigger.to),
      );
      if (due) {
        return due.to;
      }
    }
    const due = timeTriggersOf(story).find(
      (trigger) =>
        isDue(story, draft.calendar, trigger) &&
        chapters.works(trigger.to, draft.sectionId) &&
        !draft.servedTriggers?.includes(trigger.id) &&
        !draft.redirects.includes(trigger.to),
    );
    return due?.to ?? null;
  };

  /** A threshold on the calendar is spent when the reader is in its target while it holds. */
  const spendTimeTriggers = (draft: GameState) => {
    for (const trigger of timeTriggersOf(story)) {
      const { id, to } = trigger;
      if (
        to === draft.sectionId &&
        chapters.works(to, draft.sectionId) &&
        isDue(story, draft.calendar, trigger) &&
        !draft.servedTriggers?.includes(id)
      ) {
        draft.servedTriggers = [...(draft.servedTriggers ?? []), id];
      }
    }
  };

  /** Makes the next due redirect pending, or closes the chain of redirects if there is none. */
  const redirect = (draft: GameState, ignoredStat?: string) => {
    spendTimeTriggers(draft);
    draft.pendingSectionId = dueRedirect(draft, ignoredStat);
    draft.redirects =
      draft.pendingSectionId === null ? [] : [...draft.redirects, draft.pendingSectionId];
  };

  interface Arrival {
    /** The way taken from the section the reader is in; none when a game starts. */
    by?: string;
    /** The reader followed a redirect. */
    redirected?: boolean;
    ignoredStat?: string;
  }

  /** Moves the draft into a section. */
  const enter = (draft: GameState, sectionId: string, arrival: Arrival = {}) => {
    if (arrival.by !== undefined) {
      addPassage(draft.passages, [draft.sectionId, arrival.by, sectionId]);
      addPassage(draft.memory.passages, [draft.sectionId, arrival.by, sectionId]);
    }
    const begun = chapters.begun(draft.sectionId, sectionId);
    draft.sectionId = sectionId;
    draft.enemyHealth = null;
    if (begun) {
      carryInto(story, draft, begun);
    }
    if (asksArrival) {
      const firstInRun = !draft.visited.includes(sectionId);
      const firstEver = firstInRun && !draft.memory.visited.includes(sectionId);
      draft.arrival = { firstInRun, firstEver };
    } else {
      delete draft.arrival;
    }
    addOnce(draft.visited, sectionId);
    addOnce(draft.memory.visited, sectionId);
    const section = sectionOf(draft);
    apply(story, draft, section.onEnter);
    if (arrival.redirected && section.type === 'ending') {
      draft.pendingSectionId = null;
      draft.redirects = [];
    } else {
      redirect(draft, arrival.ignoredStat);
    }
    if (draft.pendingSectionId !== null) {
      return;
    }
    if (section.type === 'ending') {
      draft.status = 'ended';
      // The latest ending goes last, also when it had been reached before.
      draft.memory.endings = [
        ...draft.memory.endings.filter((name) => name !== section.ending),
        section.ending,
      ];
    } else if (section.type === 'combat') {
      draft.enemyHealth = section.enemy.health;
    }
  };

  const choose = (draft: GameState, id: string) => {
    const section = sectionOf(draft);
    if (section.type !== 'choices') {
      notAllowed({ type: 'choose', choice: id });
    }
    const choice = section.choices.find((candidate) => candidate.id === id);
    if (!choice) {
      throw new EngineError('unknown-choice', `No choice "${id}" in "${draft.sectionId}"`);
    }
    if (!isOpen(draft, choice)) {
      throw new EngineError('choice-locked', `Choice "${id}" is not available`);
    }
    apply(story, draft, choice.effects);
    enter(draft, choice.to, { by: choice.id });
  };

  const resolveCheck = (draft: GameState, check: Check, dice: number[]) => {
    if (check.rule === 'roll-under') {
      const total = sum(dice) + check.modifier;
      const target = lookup(draft.stats, check.stat);
      return { total, target, success: total <= target };
    }
    const bonus = check.stat === undefined ? 0 : lookup(draft.stats, check.stat);
    const total = sum(dice) + bonus;
    return { total, target: check.difficulty, success: total >= check.difficulty };
  };

  const roll = (draft: GameState) => {
    const section = sectionOf(draft);
    if (section.type !== 'check') {
      notAllowed({ type: 'roll' });
    }
    const { state, values } = rollDiceWith(draft.rng, section.check.dice);
    draft.rng = state;
    const result = resolveCheck(draft, section.check, values);
    draft.lastRoll = { kind: 'check', dice: values, ...result };
    const way = result.success ? 'success' : 'failure';
    apply(story, draft, section[way].effects);
    enter(draft, section[way].to, { by: way });
  };

  const fightRound = (draft: GameState, section: CombatSection) => {
    const rules = story.combat;
    if (!rules || draft.enemyHealth === null) {
      notAllowed({ type: 'attack' });
    }
    const hero = rollDiceWith(draft.rng, rules.dice);
    const enemy = rollDiceWith(hero.state, rules.dice);
    draft.rng = enemy.state;
    const heroTotal = sum(hero.values) + lookup(draft.stats, rules.attackStat);
    const enemyTotal = sum(enemy.values) + section.enemy.attack;
    const damaged = heroTotal > enemyTotal ? 'enemy' : enemyTotal > heroTotal ? 'hero' : null;
    draft.lastRoll = {
      kind: 'combat-round',
      heroDice: hero.values,
      heroTotal,
      enemyDice: enemy.values,
      enemyTotal,
      damaged,
    };

    let enemyHealth = draft.enemyHealth;
    if (damaged === 'enemy') {
      enemyHealth -= rules.damageToEnemy;
    } else if (damaged === 'hero') {
      const health = lookup(draft.stats, rules.healthStat);
      setStat(story, draft, rules.healthStat, health - rules.damageToPlayer);
    }

    if (enemyHealth <= 0) {
      apply(story, draft, section.victory.effects);
      enter(draft, section.victory.to, { by: 'victory' });
    } else if (lookup(draft.stats, rules.healthStat) <= lookup(story.stats, rules.healthStat).min) {
      // The combat names its own defeat section: it wins over the health thresholds.
      apply(story, draft, section.defeat.effects);
      enter(draft, section.defeat.to, { by: 'defeat', ignoredStat: rules.healthStat });
    } else {
      // A threshold that holds after this round takes the reader away from the fight.
      redirect(draft);
      draft.enemyHealth = draft.pendingSectionId === null ? enemyHealth : null;
    }
  };

  const answer = (draft: GameState, value: string) => {
    const section = sectionOf(draft);
    if (section.type !== 'input') {
      notAllowed({ type: 'answer', value });
    }
    const { maxLength, fallbackKey } = lookup(story.variables, section.variable);
    const unanswered = fallbackKey !== undefined && value.trim() === '';
    const text = readAnswer(value, maxLength);
    if (text === null && !unanswered) {
      throw new EngineError(
        'invalid-answer',
        `An answer has 1 to ${maxLength} characters and no control characters`,
      );
    }
    if (text === null) {
      draft.variables = Object.fromEntries(
        Object.entries(draft.variables).filter(([name]) => name !== section.variable),
      );
    } else {
      draft.variables[section.variable] = text;
    }
    apply(story, draft, section.next.effects);
    enter(draft, section.next.to, { by: 'next' });
  };

  const reduce = (state: GameState, action: Action): GameState => {
    if (state.storyId !== story.id) {
      throw new EngineError('story-mismatch', `The state belongs to "${state.storyId}"`);
    }
    if (state.status === 'ended') {
      throw new EngineError('game-over', 'The game has ended');
    }
    if ((state.pendingSectionId !== null) !== (action.type === 'continue')) {
      notAllowed(action);
    }

    const draft = copyState(state);
    switch (action.type) {
      case 'continue':
        enter(draft, state.pendingSectionId as string, { by: '@redirect', redirected: true });
        break;
      case 'choose':
        choose(draft, action.choice);
        break;
      case 'roll':
        roll(draft);
        break;
      case 'answer':
        answer(draft, action.value);
        break;
      case 'attack':
      case 'flee': {
        const section = sectionOf(draft);
        if (section.type !== 'combat') {
          notAllowed(action);
        }
        if (action.type === 'attack') {
          fightRound(draft, section);
        } else if (section.flee) {
          apply(story, draft, section.flee.effects);
          enter(draft, section.flee.to, { by: 'flee' });
        } else {
          notAllowed(action);
        }
        break;
      }
    }
    return draft;
  };

  const start = ({ seed, memory = emptyMemory(story.id) }: NewGameOptions): GameState => {
    if (!Number.isSafeInteger(seed)) {
      throw new EngineError('invalid-seed', `The seed must be a safe integer, got ${seed}`);
    }
    if (memory.storyId !== story.id) {
      throw new EngineError('memory-story-mismatch', `The memory belongs to "${memory.storyId}"`);
    }
    const remembered = normaliseMemory(memory);
    const run = remembered.runs + 1;
    const draft: GameState = {
      storyId: story.id,
      seed,
      rng: seed >>> 0,
      status: 'playing',
      sectionId: story.start,
      visited: [],
      passages: [],
      run,
      stats: initialStats(story),
      inventory: {},
      keywords: [],
      variables: {},
      calendar: firstMoment(story),
      enemyHealth: null,
      pendingSectionId: null,
      redirects: [],
      lastRoll: null,
      memory: { ...remembered, runs: run },
    };
    enter(draft, story.start);
    return draft;
  };

  const choices = (state: GameState): ChoiceView[] => {
    const section = sectionOf(state);
    if (section.type !== 'choices' || state.pendingSectionId !== null) {
      return [];
    }
    return section.choices.flatMap((choice): ChoiceView[] => {
      const { id, textKey, when, lockedTextKey, ifLocked, group } = choice;
      const grouped = group !== undefined && { group };
      if (isOpen(state, choice)) {
        return [{ id, textKey, available: true, ...grouped }];
      }
      if (ifLocked === 'hide' || !isShown(state, choice)) {
        return [];
      }
      return [
        {
          id,
          textKey,
          available: false,
          ...grouped,
          ...(lockedTextKey !== undefined && { lockedTextKey }),
          ...(when && isKnownToReader(story, state, when) && { requirement: when }),
        },
      ];
    });
  };

  const text = (state: GameState): string[] => {
    const { textKey, body = [] } = sectionOf(state);
    if (textKey !== undefined) {
      return [textKey];
    }
    return body
      .filter((fragment) => !fragment.when || holds(story, state, fragment.when))
      .map((fragment) => fragment.textKey);
  };

  const actions = (state: GameState): AvailableAction[] => {
    if (state.status === 'ended') {
      return [];
    }
    if (state.pendingSectionId !== null) {
      return [{ type: 'continue' }];
    }
    const section = sectionOf(state);
    switch (section.type) {
      case 'choices':
        return choices(state)
          .filter((view) => view.available)
          .map((view) => ({ type: 'choose', choice: view.id }));
      case 'check':
        return [{ type: 'roll' }];
      case 'input': {
        const { maxLength, fallbackKey } = lookup(story.variables, section.variable);
        const optional = fallbackKey !== undefined && { optional: true as const };
        return [{ type: 'answer', variable: section.variable, maxLength, ...optional }];
      }
      case 'combat':
        return section.flee ? [{ type: 'attack' }, { type: 'flee' }] : [{ type: 'attack' }];
      case 'ending':
        return [];
    }
  };

  return {
    story,
    start,
    reduce,
    text,
    choices,
    actions,
    replay: (options, taken) => taken.reduce(reduce, start(options)),
  };
}
