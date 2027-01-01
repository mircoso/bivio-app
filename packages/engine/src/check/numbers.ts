/**
 * The stats that are followed by themselves. Money, friendships or a debt make as many states as
 * the values they can have, one for each combination, though most of the time nothing tells them
 * apart. Here a state does not hold them: the exploration keeps, for each state, the set of the
 * combinations that games really bring there, and moves them all together.
 *
 * The engine alone knows the rules. It plays one combination; what it applies on the way, and what
 * is asked about these stats, is noted down. All the combinations that would have given the same
 * answers go the same way, each to the values the same effects give it. So nothing is estimated:
 * what is found is what playing each of them by itself would find.
 */
import { carriedIn, chaptersOf, lowered } from '../chapters';
import { holds, within } from '../conditions';
import { lookup } from '../lookup';
import type { Condition, Effect, Story } from '../schema';
import type { GameState } from '../state';
import type { StatQuestions, TextCondition } from './abstraction';
import { highest, lowest } from './dice';
import { conditionsOfChoice, effectsOf } from './walk';

/**
 * The most combinations of values there may be: each state takes a bit for each of them. The stats
 * that do not fit stay in the states.
 */
const MOST_COMBINATIONS = 8192;

/** A stat followed by itself, with every value it can ever have, in order. */
export interface ApartStat {
  name: string;
  values: readonly number[];
  /** See `StatQuestions`. */
  ceiling: number;
}

/** Every value the effects of a story can give a stat, or null when they are too many. */
function valuesOf(story: Story, name: string, ceiling: number): number[] | null {
  const { initial, min, max = Number.POSITIVE_INFINITY } = lookup(story.stats, name);
  const within = (value: number) => Math.min(ceiling, Math.max(min, Math.min(value, max)));
  const moves = [
    ...effectsOf(story).flatMap((effect) =>
      effect.type === 'changeStat' && effect.stat === name
        ? [(value: number) => value + effect.by]
        : effect.type === 'setStat' && effect.stat === name
          ? [() => effect.value]
          : [],
    ),
    ...story.chapters.flatMap(({ carries }) => {
      const steps = carriedIn(carries.stats).get(name);
      return steps ? [(value: number) => lowered(value, steps, min)] : [];
    }),
  ];
  const found = new Set([initial]);
  for (const value of found) {
    for (const move of moves) {
      found.add(within(move(value)));
    }
    if (found.size > MOST_COMBINATIONS) {
      return null;
    }
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * The stats that can be followed by themselves: those with no threshold of their own, which would
 * take the reader away, and no part in the fights. Those with more values come first, since they
 * make the most states.
 */
export function apartStats(
  story: Story,
  asked: ReadonlyMap<string, StatQuestions>,
): readonly ApartStat[] {
  const { attackStat, healthStat } = story.combat ?? {};
  let size = 1;
  return [...asked]
    .flatMap(([name, { ceiling = Number.POSITIVE_INFINITY }]): ApartStat[] => {
      const { triggers } = lookup(story.stats, name);
      if (triggers.length > 0 || name === attackStat || name === healthStat) {
        return [];
      }
      const values = valuesOf(story, name, ceiling);
      return values && values.length > 1 ? [{ name, values, ceiling }] : [];
    })
    .sort((one, other) => other.values.length - one.values.length)
    .filter(({ values }) => {
      const fits = size * values.length <= MOST_COMBINATIONS;
      size *= fits ? values.length : 1;
      return fits;
    });
}

/** A question about one of the stats, by its place among them. */
interface Question {
  stat: number;
  atLeast?: number | undefined;
  atMost?: number | undefined;
}

/** What a list of effects has to do with the stats. */
interface Listed {
  id: number;
  questions: Question[];
  changes: { stat: number; effect: Effect & { type: 'changeStat' | 'setStat' } }[];
}

/**
 * How far a way has been followed. For every value of every stat, one stat after the other: whether
 * it would have given the same answers so far, and what it has become.
 */
interface Followed {
  same: Uint8Array;
  now: Float64Array;
  next: Map<string, Followed>;
  ends: Map<string, Way>;
}

/** Where combinations go on a way: which of them go it, and what each becomes. */
export interface Way {
  same: Uint8Array;
  /** Whether that is all of them. */
  all: boolean;
  /** The combination each becomes; null when they all stay as they are. */
  table: Uint16Array | null;
}

/** Some of the combinations: null stands for all of them. */
export interface Part {
  mask: Uint32Array | null;
  size: number;
}

export interface Numbers {
  stats: readonly ApartStat[];
  /** How many combinations there are: 1, of nothing, when there are no such stats. */
  size: number;
  /** The combination of a state, as it is kept where the state is. */
  combinationOf(state: GameState): number;
  /** The state with the values of a combination. */
  give(state: GameState, combination: number): GameState;
  /** The values of a combination, in the order of the stats. */
  valuesOf(combination: number): number[];
  /** Starts following the ways out of a state, which has its values. */
  from(state: GameState): void;
  /** Starts again from that state, for another of its ways. */
  again(): void;
  /** To be told of the effects as they are applied: see `riggedEngine`. */
  watch(draft: GameState, effects: readonly Effect[]): void;
  /** The way followed, once the state it leads to is known. */
  arrived(reached: GameState): Way;
  /** The combinations that answer as the state does on its page and on all of the given ways. */
  partOf(ways: readonly Way[]): Part;
}

export function numbers(
  story: Story,
  stats: readonly ApartStat[],
  keeps: (state: GameState, stat: string) => boolean,
  texts: readonly TextCondition[],
): Numbers {
  const chapters = chaptersOf(story);
  const places = new Map(stats.map(({ name }, i) => [name, i]));
  const indexes = stats.map(({ values }) => new Map(values.map((value, i) => [value, i])));
  const firsts = stats.map((_, i) =>
    stats.slice(0, i).reduce((sum, { values }) => sum + values.length, 0),
  );
  const strides = stats.map((_, i) =>
    stats.slice(0, i).reduce((product, { values }) => product * values.length, 1),
  );
  const size = stats.reduce((product, { values }) => product * values.length, 1);
  const initial = stats.map(
    ({ name }, i) => indexes[i]?.get(lookup(story.stats, name).initial) as number,
  );

  const indexIn = (stat: number, combination: number) =>
    Math.floor(combination / (strides[stat] as number)) % (stats[stat] as ApartStat).values.length;
  const valueIn = (stat: number, combination: number) =>
    stats[stat]?.values[indexIn(stat, combination)] as number;

  /** Where a value is among those of a stat, as it is kept where a state is. */
  const kept = (state: GameState, stat: number, value: number): number => {
    const { name, ceiling } = stats[stat] as ApartStat;
    const place = keeps(state, name) ? indexes[stat]?.get(Math.min(value, ceiling)) : initial[stat];
    if (place === undefined) {
      throw new Error(`The stat "${name}" has a value that was not foreseen: ${value}`);
    }
    return place;
  };
  const combinationOf = (state: GameState) =>
    stats.reduce(
      (sum, { name }, i) =>
        sum + kept(state, i, state.stats[name] as number) * (strides[i] as number),
      0,
    );

  /** What a condition asks about the stats. */
  const questionsIn = (condition: Condition | undefined): Question[] => {
    switch (condition?.type) {
      case 'all':
      case 'any':
        return condition.of.flatMap(questionsIn);
      case 'not':
        return questionsIn(condition.condition);
      case 'stat': {
        const stat = places.get(condition.stat);
        const { atLeast, atMost } = condition;
        return stat === undefined ? [] : [{ stat, atLeast, atMost }];
      }
      default:
        return [];
    }
  };

  /** What is asked about the stats on the page of a section, before anything is done there. */
  const onPage = new Map(
    Object.entries(story.sections).map(([name, section]): [string, Question[]] => {
      const asked = texts
        .filter((text) => text.section === name)
        .flatMap(({ condition }) => questionsIn(condition));
      if (section.type === 'choices') {
        asked.push(...section.choices.flatMap(conditionsOfChoice).flatMap(questionsIn));
      } else if (section.type === 'check') {
        const { check } = section;
        const stat = check.stat === undefined ? undefined : places.get(check.stat);
        if (stat !== undefined) {
          for (const thrown of [lowest(check.dice), highest(check.dice)]) {
            const total = thrown.reduce((sum, face) => sum + face, 0);
            const atLeast =
              check.rule === 'roll-under' ? total + check.modifier : check.difficulty - total;
            asked.push({ stat, atLeast });
          }
        }
      }
      return [name, asked];
    }),
  );

  const lists = new Map<readonly Effect[], Listed>();
  const listed = (effects: readonly Effect[]): Listed => {
    let found = lists.get(effects);
    if (!found) {
      found = {
        id: lists.size,
        questions: effects.flatMap(({ when }) => questionsIn(when)),
        changes: effects.flatMap((effect) => {
          const stat =
            effect.type === 'changeStat' || effect.type === 'setStat'
              ? places.get(effect.stat)
              : undefined;
          return stat === undefined
            ? []
            : [{ stat, effect: effect as Listed['changes'][0]['effect'] }];
        }),
      };
      lists.set(effects, found);
    }
    return found;
  };

  /** Goes through the values of a stat, by their places in `Followed`. */
  const each = (stat: number, visit: (place: number) => void) => {
    const first = firsts[stat] as number;
    const { length } = (stats[stat] as ApartStat).values;
    for (let place = first; place < first + length; place += 1) {
      visit(place);
    }
  };

  const start: Followed = {
    same: new Uint8Array(stats.reduce((sum, { values }) => sum + values.length, 0)).fill(1),
    now: Float64Array.from(stats.flatMap(({ values }) => values)),
    next: new Map(),
    ends: new Map(),
  };
  /** One step more, worked out the first time it is taken. */
  const step = (from: Followed, key: string, work: (to: Followed) => void): Followed => {
    let to = from.next.get(key);
    if (!to) {
      to = { same: from.same.slice(), now: from.now.slice(), next: new Map(), ends: new Map() };
      work(to);
      from.next.set(key, to);
    }
    return to;
  };
  const answersOf = (questions: readonly Question[], state: GameState) =>
    questions.map((question) =>
      within(state.stats[(stats[question.stat] as ApartStat).name] as number, question),
    );
  const keepSame = (to: Followed, questions: readonly Question[], answers: readonly boolean[]) => {
    questions.forEach((question, i) => {
      each(question.stat, (place) => {
        if (within(to.now[place] as number, question) !== answers[i]) {
          to.same[place] = 0;
        }
      });
    });
  };
  const written = (answers: readonly boolean[]) => answers.map(Number).join('');

  let played: GameState;
  let page = start;
  let at = start;
  let section = '';

  const again = () => {
    at = page;
    section = played.sectionId;
  };

  const from = (state: GameState) => {
    played = state;
    const questions = onPage.get(state.sectionId) as Question[];
    page = start;
    if (questions.length > 0) {
      const answers = answersOf(questions, state);
      page = step(start, `on ${state.sectionId} ${written(answers)}`, (to) => {
        keepSame(to, questions, answers);
      });
    }
    again();
  };

  const watch = (draft: GameState, effects: readonly Effect[]) => {
    const begun = chapters.begun(section, draft.sectionId);
    section = draft.sectionId;
    if (begun) {
      at = step(at, `into ${begun.id}`, (to) => {
        const carried = carriedIn(begun.carries.stats);
        stats.forEach(({ name }, stat) => {
          const { initial: value, min } = lookup(story.stats, name);
          const steps = carried.get(name);
          each(stat, (place) => {
            to.now[place] =
              steps === undefined ? value : lowered(to.now[place] as number, steps, min);
          });
        });
      });
    }
    const { id, questions, changes } = listed(effects);
    if (questions.length + changes.length === 0) {
      return;
    }
    // As the engine does: first all the conditions of the list, then its effects in order.
    const answers = answersOf(questions, draft);
    const due = changes.map(({ effect }) => !effect.when || holds(story, draft, effect.when));
    at = step(at, `${id} ${written(answers)} ${written(due)}`, (to) => {
      keepSame(to, questions, answers);
      changes.forEach(({ stat, effect }, i) => {
        if (due[i]) {
          const { min, max = Number.POSITIVE_INFINITY } = lookup(story.stats, effect.stat);
          each(stat, (place) => {
            const value =
              effect.type === 'setStat' ? effect.value : (to.now[place] as number) + effect.by;
            to.now[place] = Math.max(min, Math.min(value, max));
          });
        }
      });
    });
  };

  const tables = new Map<string, Uint16Array | null>();
  /** The table of a way, from the place each value of each stat goes to among those of the stat. */
  const tableOf = (to: readonly number[]): Uint16Array | null => {
    const key = to.join();
    let table = tables.get(key);
    if (table === undefined) {
      const target = (combination: number) =>
        stats.reduce(
          (sum, _, i) =>
            sum +
            (to[(firsts[i] as number) + indexIn(i, combination)] as number) *
              (strides[i] as number),
          0,
        );
      const whole = Uint16Array.from({ length: size }, (_, combination) => target(combination));
      table = whole.every((value, i) => value === i) ? null : whole;
      tables.set(key, table);
    }
    return table;
  };

  const arrived = (reached: GameState): Way => {
    const key = `${reached.status} ${reached.sectionId}`;
    let way = at.ends.get(key);
    if (!way) {
      const to = stats.flatMap(({ values }, i) =>
        values.map((_, j) => kept(reached, i, at.now[(firsts[i] as number) + j] as number)),
      );
      way = { same: at.same, all: !at.same.includes(0), table: tableOf(to) };
      at.ends.set(key, way);
    }
    // Should the engine ever change a stat in a way that is not followed here, nothing that is found
    // could be trusted.
    const combination = stats.reduce(
      (sum, { name }, i) =>
        sum + (indexes[i]?.get(played.stats[name] as number) as number) * (strides[i] as number),
      0,
    );
    if ((way.table?.[combination] ?? combination) !== combinationOf(reached)) {
      throw new Error(`The stats of "${played.sectionId}" were not followed as the engine plays`);
    }
    return way;
  };

  const whole: Part = { mask: null, size };
  const parts = new Map<string, Part>();
  const partOf = (ways: readonly Way[]): Part => {
    const some = ways.filter(({ all }) => !all);
    if (page === start && some.length === 0) {
      return whole;
    }
    const same = page.same.slice();
    for (const way of some) {
      way.same.forEach((value, place) => {
        same[place] = (same[place] as number) & value;
      });
    }
    const key = same.join('');
    let part = parts.get(key);
    if (!part) {
      const mask = new Uint32Array(Math.ceil(size / 32));
      let found = 0;
      for (let combination = 0; combination < size; combination += 1) {
        if (stats.every((_, i) => same[(firsts[i] as number) + indexIn(i, combination)])) {
          mask[combination >>> 5] = (mask[combination >>> 5] as number) | (1 << (combination & 31));
          found += 1;
        }
      }
      part = found === size ? whole : { mask, size: found };
      parts.set(key, part);
    }
    return part;
  };

  return {
    stats,
    size,
    combinationOf,
    give: (state, combination) =>
      size === 1
        ? state
        : {
            ...state,
            stats: {
              ...state.stats,
              ...Object.fromEntries(stats.map(({ name }, i) => [name, valueIn(i, combination)])),
            },
          },
    valuesOf: (combination) => stats.map((_, i) => valueIn(i, combination)),
    from,
    again,
    watch,
    arrived,
    partOf,
  };
}
