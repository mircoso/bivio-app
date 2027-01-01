/**
 * Forgets what the rules of a story can never tell apart, so that the states of a game are few
 * enough to be explored. Two states that become equal here behave the same from then on: the same
 * actions are open and they lead to states that become equal in turn.
 */
import { carriedIn } from '../chapters';
import type { Condition, Story } from '../schema';
import type { GameMemory, GameState } from '../state';
import { liveness, type Live } from './liveness';
import { momentOf, timeTriggersOf } from '../time';
import { timeline } from './timeline';
import { effectsOf, rulesOf } from './walk';

/**
 * What the rules of a story ask about. Only the conditions of choices and of effects count: those
 * of text fragments change what is read, never what can be done.
 */
interface Asked {
  /** The values from which an answer about a stat changes. */
  stats: Map<string, number[]>;
  items: Map<string, number>;
  keywords: Set<string>;
  visited: Set<string>;
  /** Sections that ask whether they are new to the game. */
  newToGame: Set<string>;
  /** Sections that ask whether they are new to every game, so that earlier visits matter. */
  newToAll: Set<string>;
  secrets: Set<string>;
  endingsReached: Set<string>;
  lastEnding: Set<string>;
  endings: number;
  /** The conditions of the choices and of the effects, whole. */
  conditions: Condition[];
}

/** A condition on a text, with the section whose page has it. */
export interface TextCondition {
  section: string;
  condition: Condition;
}

/** The first value from which a range can no longer change its answer. */
const edges = ({
  atLeast,
  atMost,
}: {
  atLeast?: number | undefined;
  atMost?: number | undefined;
}) => [...(atLeast === undefined ? [] : [atLeast]), ...(atMost === undefined ? [] : [atMost + 1])];

/**
 * The moments the thresholds on the calendar wait for, and those the time is made to go on to, as
 * conditions: whether each has come is kept, since what happens depends on it.
 */
function timeConditions(story: Story): Condition[] {
  const slots = story.calendar?.slots ?? [];
  const moments = [
    ...timeTriggersOf(story).map(({ atLeast }) => atLeast),
    ...effectsOf(story).flatMap((effect) => (effect.type === 'advanceTo' ? [effect] : [])),
  ];
  return moments.map((moment): Condition => {
    const { day, slot: first } = momentOf(story, moment);
    if (first === 0) {
      return { type: 'day', atLeast: day };
    }
    const later = slots.slice(first).map(({ id }): Condition => ({ type: 'timeSlot', slot: id }));
    return {
      type: 'any',
      of: [
        { type: 'day', atLeast: day + 1 },
        {
          type: 'all',
          of: [
            { type: 'day', atLeast: day, atMost: day },
            { type: 'any', of: later },
          ],
        },
      ],
    };
  });
}

function read(story: Story, texts: readonly TextCondition[]): Asked {
  const asked: Asked = {
    stats: new Map(),
    items: new Map(),
    keywords: new Set(),
    visited: new Set(),
    newToGame: new Set(),
    newToAll: new Set(),
    secrets: new Set(),
    endingsReached: new Set(),
    lastEnding: new Set(),
    endings: 0,
    conditions: [],
  };
  const stat = (name: string, values: number[]) =>
    asked.stats.set(name, [...(asked.stats.get(name) ?? []), ...values]);

  const item = (name: string, quantity: number) =>
    asked.items.set(name, Math.max(quantity, asked.items.get(name) ?? 0));

  const note = (condition: Condition, section: string) => {
    switch (condition.type) {
      case 'firstVisit':
        asked.newToGame.add(section);
        asked.visited.add(section);
        break;
      case 'firstVisitEver':
        asked.newToAll.add(section);
        break;
      case 'stat':
        stat(condition.stat, edges(condition));
        break;
      case 'item':
        item(condition.item, condition.atLeast);
        break;
      case 'keyword':
        asked.keywords.add(condition.keyword);
        break;
      case 'visited':
        asked.visited.add(condition.section);
        break;
      case 'secretDiscovered':
        asked.secrets.add(condition.secret);
        break;
      case 'endingReached':
        asked.endingsReached.add(condition.ending);
        break;
      case 'lastEnding':
        asked.lastEnding.add(condition.ending);
        break;
      case 'endingsReached':
        asked.endings = Math.max(asked.endings, condition.atLeast);
        break;
    }
  };
  const visit = (condition: Condition, section: string) => {
    if (condition.type === 'all' || condition.type === 'any') {
      condition.of.forEach((inner) => visit(inner, section));
    } else if (condition.type === 'not') {
      visit(condition.condition, section);
    } else {
      note(condition, section);
    }
  };
  for (const [name, section] of Object.entries(story.sections)) {
    for (const { condition } of rulesOf(name, section)) {
      asked.conditions.push(condition);
      visit(condition, name);
    }
  }

  for (const { section, condition } of texts) {
    asked.conditions.push(condition);
    visit(condition, section);
  }

  for (const [name, { triggers }] of Object.entries(story.stats)) {
    triggers.forEach((trigger) => stat(name, edges(trigger)));
  }
  for (const section of Object.values(story.sections)) {
    if (section.type === 'check') {
      const { check } = section;
      if (check.rule === 'roll-under') {
        stat(check.stat, [check.dice.count * check.dice.sides + check.modifier]);
      } else if (check.stat !== undefined) {
        stat(check.stat, [check.difficulty - check.dice.count]);
      }
    } else if (section.type === 'combat' && story.combat) {
      const { count, sides } = story.combat.dice;
      stat(story.combat.attackStat, [section.enemy.attack + count * (sides - 1) + 1]);
      stat(story.combat.healthStat, []);
    }
  }
  // A chapter that carries a value lowered to a step tells apart those on the two sides of it.
  for (const { carries } of story.chapters) {
    carriedIn(carries.stats).forEach((steps, name) => stat(name, [...(steps ?? [])]));
    carriedIn(carries.items).forEach((steps, name) => item(name, Math.max(1, ...(steps ?? []))));
  }
  return asked;
}

/**
 * The value above which more of a stat makes no difference, for the stats that no effect lowers
 * and that have no maximum: without it their values would have no end.
 */
function ceilings(story: Story, asked: Asked): Map<string, number> {
  const effects = effectsOf(story);
  const lowered = new Set(
    effects.flatMap((effect) =>
      effect.type === 'changeStat' && effect.by < 0 ? [effect.stat] : [],
    ),
  );
  if (story.combat) {
    lowered.add(story.combat.healthStat);
  }
  return new Map(
    [...asked.stats].flatMap(([name, values]): [string, number][] => {
      const definition = story.stats[name];
      if (!definition || definition.max !== undefined || lowered.has(name)) {
        return [];
      }
      const set = effects.flatMap((effect) =>
        effect.type === 'setStat' && effect.stat === name ? [effect.value] : [],
      );
      return [[name, Math.max(definition.min, definition.initial, ...values, ...set)]];
    }),
  );
}

/** What is asked about each stat that any rule asks about. */
export interface StatQuestions {
  /** The value above which more makes no difference, for a stat that only grows. */
  ceiling?: number;
}

export function askedStats(
  story: Story,
  texts: readonly TextCondition[] = [],
): ReadonlyMap<string, StatQuestions> {
  const asked = read(story, texts);
  const ceiling = ceilings(story, asked);
  return new Map(
    [...asked.stats.keys()].map((name) => {
      const top = ceiling.get(name);
      return [name, top === undefined ? {} : { ceiling: top }];
    }),
  );
}

export interface Abstraction {
  state(state: GameState): GameState;
  memory(memory: GameMemory): GameMemory;
  /** Whether the value of a stat can still matter from where a state is. */
  keeps(state: GameState, stat: string): boolean;
}

export interface AbstractionOptions {
  /** Also leave out what nothing ahead of the section can ask about: see `liveness`. */
  forgetting?: boolean;
  /** Stats followed by themselves: see `numbers`. In the states they stay as a game starts. */
  apart?: ReadonlySet<string>;
  /** Conditions of texts whose answers must be kept too. */
  texts?: readonly TextCondition[];
}

export function abstraction(
  story: Story,
  { forgetting = true, apart = new Set(), texts = [] }: AbstractionOptions = {},
): Abstraction {
  const live = forgetting ? liveness(story, texts) : null;
  const asked = read(story, texts);
  const ceiling = ceilings(story, asked);
  const told = new Set(texts.map(({ section }) => section));
  const removed = new Set(
    effectsOf(story).flatMap((effect) => (effect.type === 'removeItem' ? [effect.item] : [])),
  );

  const moment = timeline(story, [...asked.conditions, ...timeConditions(story)]);

  const among = (names: readonly string[], known: Set<string>) =>
    names.filter((name) => known.has(name)).sort();

  /**
   * The endings that can matter, the latest one last. Below the largest number of endings asked
   * for, each one counts; from there on the number no longer matters, and neither does which of
   * the endings that no condition names have been reached.
   */
  const named = new Set([...asked.endingsReached, ...asked.lastEnding]);
  const unnamed = Object.keys(story.endings)
    .filter((name) => !named.has(name))
    .sort();
  const endings = (reached: readonly string[]) => {
    const last = reached.at(-1);
    const known = reached.filter((name) => Object.hasOwn(story.endings, name));
    let kept = known;
    let latest = asked.lastEnding.size > 0 ? last : undefined;
    if (known.length >= asked.endings) {
      kept = known.filter((name) => named.has(name));
      kept.push(...unnamed.slice(0, Math.max(0, asked.endings - kept.length)));
      if (latest !== undefined && !named.has(latest)) {
        latest = unnamed[0];
      }
    }
    const rest = [...new Set(kept)].filter((name) => name !== latest).sort();
    return latest === undefined ? rest : [...rest, latest];
  };

  const memory = ({ storyId, endings: reached, secrets, visited }: GameMemory): GameMemory => ({
    storyId,
    endings: endings(reached),
    secrets: among(secrets, asked.secrets),
    // No rule reads what other games have gone through or counted, and of what they have visited
    // only where a section asks whether it is new to every game.
    visited: among(visited, asked.newToAll),
    passages: [],
    runs: 0,
    era: 0,
    untraced: [],
  });

  /**
   * After the ending only what the next game starts with is left to tell states apart, unless its
   * page has a text to answer for.
   */
  const over = ({ status, sectionId }: GameState) => status === 'ended' && !told.has(sectionId);
  const keeps = (from: GameState, stat: string) =>
    !over(from) && asked.stats.has(stat) && (live?.get(from.sectionId)?.stats.has(stat) ?? true);

  const state = (from: GameState): GameState => {
    const ahead: Live | undefined = live?.get(from.sectionId);
    const matters = (kind: 'items' | 'keywords' | 'visited', name: string) =>
      !ahead || ahead[kind].has(name);
    return {
      ...from,
      seed: 0,
      rng: 0,
      lastRoll: null,
      variables: {},
      passages: [],
      run: 1,
      ...(from.arrival && {
        arrival: {
          firstInRun: asked.newToGame.has(from.sectionId) && from.arrival.firstInRun,
          firstEver: asked.newToAll.has(from.sectionId) && from.arrival.firstEver,
        },
      }),
      visited: among(from.visited, asked.visited).filter((name) => matters('visited', name)),
      stats: Object.fromEntries(
        Object.entries(story.stats).map(([name, definition]) => {
          const value = from.stats[name] ?? definition.initial;
          return [
            name,
            !apart.has(name) && keeps(from, name)
              ? Math.min(value, ceiling.get(name) ?? value)
              : definition.initial,
          ];
        }),
      ),
      inventory: Object.fromEntries(
        Object.entries(from.inventory)
          .filter(([name]) => asked.items.has(name) && matters('items', name))
          .map(([name, quantity]): [string, number] => [
            name,
            removed.has(name) ? quantity : Math.min(quantity, asked.items.get(name) ?? quantity),
          ])
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
      keywords: among(from.keywords, asked.keywords).filter((name) => matters('keywords', name)),
      calendar:
        from.calendar && (ahead && !ahead.time ? { day: 1, slot: 0 } : moment(from.calendar)),
      ...(from.servedTriggers && { servedTriggers: [...from.servedTriggers].sort() }),
      memory: memory(from.memory),
      ...(over(from) && {
        visited: [],
        stats: {},
        inventory: {},
        keywords: [],
        calendar: null,
        servedTriggers: undefined,
        arrival: undefined,
      }),
    };
  };

  return { state, memory, keeps };
}
