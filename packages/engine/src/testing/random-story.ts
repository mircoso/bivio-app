/** Small stories made at random from a seed, to compare two ways of checking them. */
import { rollDice } from '../rng';

/** Numbers from 0 to `below - 1`, always the same for the same seed. */
function source(seed: number) {
  let state = seed >>> 0;
  const next = (below: number) => {
    const rolled = rollDice(state, { count: 1, sides: below < 2 ? 2 : below });
    state = rolled.state;
    return below < 2 ? 0 : (rolled.values[0] as number) - 1;
  };
  return {
    next,
    chance: (percent: number) => next(100) < percent,
    pick: <T>(list: readonly T[]) => list[next(list.length)] as T,
  };
}

export function randomStory(seed: number, count?: number): Record<string, unknown> {
  const random = source(seed);
  const size = count ?? 5 + random.next(8);
  const names = Array.from({ length: size }, (_, i) => (i === 0 ? 'start' : `s${i}`));
  const endings = ['e0', 'e1'];
  const endingSections = [`s${size - 1}`, `s${size - 2}`];
  const stats = ['a', 'b'];
  const items = ['lamp', 'key'];
  const keywords = ['k', 'w'];

  /** Mostly forwards, so that there are parts of the story left behind for good. */
  const target = (from: number) =>
    random.chance(85) && from < size - 1
      ? (names[from + 1 + random.next(size - from - 1)] as string)
      : random.pick(names);

  const effect = () =>
    random.pick([
      { type: 'changeStat', stat: random.pick(stats), by: random.chance(50) ? 1 : -1 },
      { type: 'setStat', stat: random.pick(stats), value: random.next(4) },
      { type: 'addItem', item: random.pick(items) },
      { type: 'removeItem', item: random.pick(items) },
      { type: 'addKeyword', keyword: random.pick(keywords) },
      { type: 'removeKeyword', keyword: random.pick(keywords) },
      { type: 'discoverSecret', secret: 'x' },
      { type: 'advanceTime' },
    ]);
  const effects = () => (random.chance(40) ? [effect()] : []);

  const condition = (depth = 0): Record<string, unknown> => {
    const simple: Record<string, unknown>[] = [
      { type: 'stat', stat: random.pick(stats), atLeast: random.next(4) },
      { type: 'stat', stat: random.pick(stats), atMost: random.next(4) },
      { type: 'item', item: random.pick(items), atLeast: 1 + random.next(2) },
      { type: 'keyword', keyword: random.pick(keywords) },
      { type: 'visited', section: random.pick(names) },
      { type: 'secretDiscovered', secret: 'x' },
      { type: 'endingReached', ending: random.pick(endings) },
      { type: 'lastEnding', ending: random.pick(endings) },
      { type: 'endingsReached', atLeast: 1 + random.next(2) },
      { type: 'day', atLeast: 1 + random.next(2) },
      { type: 'timeSlot', slot: random.pick(['am', 'pm']) },
    ];
    if (depth > 0 || random.chance(70)) {
      return random.pick(simple);
    }
    return random.pick([
      { type: 'not', condition: condition(depth + 1) },
      { type: 'all', of: [condition(depth + 1), condition(depth + 1)] },
      { type: 'any', of: [condition(depth + 1), condition(depth + 1)] },
    ]);
  };

  const sections = Object.fromEntries(
    names.map((name, i) => {
      const ending = endingSections.indexOf(name);
      if (ending >= 0) {
        return [name, { type: 'ending', textKey: 't', ending: endings[ending] }];
      }
      const base = { textKey: 't', onEnter: effects() };
      const roll = random.next(10);
      if (roll === 0) {
        const check = {
          rule: 'roll-under',
          dice: { count: 1, sides: 4 },
          stat: random.pick(stats),
        };
        const success = { to: target(i), effects: effects() };
        const failure = { to: target(i), effects: effects() };
        return [name, { ...base, type: 'check', check, success, failure }];
      }
      if (roll === 1) {
        const enemy = { nameKey: 't', attack: random.next(4), health: 1 + random.next(3) };
        const outcome = () => ({ to: target(i), effects: effects() });
        return [
          name,
          {
            ...base,
            type: 'combat',
            enemy,
            victory: outcome(),
            defeat: outcome(),
            ...(random.chance(30) && { flee: outcome() }),
          },
        ];
      }
      const choices = Array.from({ length: 1 + random.next(3) }, (_, c) => ({
        id: `c${c}`,
        textKey: 't',
        to: target(i),
        effects: effects(),
        ...(random.chance(45) && c > 0 && { when: condition() }),
      }));
      return [name, { ...base, type: 'choices', choices }];
    }),
  );

  const trigger = () => ({ atMost: 0, to: random.pick(names.slice(1)) });
  return {
    formatVersion: 1,
    id: 'random',
    baseLanguage: 'it',
    titleKey: 't',
    start: 'start',
    stats: {
      a: { nameKey: 't', initial: 2, max: 4, ...(random.chance(20) && { triggers: [trigger()] }) },
      b: { nameKey: 't', initial: 1, max: 3 },
    },
    items: { lamp: { nameKey: 't', max: 2 }, key: { nameKey: 't', max: 2 } },
    keywords,
    endings: { e0: { titleKey: 't' }, e1: { titleKey: 't' } },
    secrets: { x: { titleKey: 't' } },
    calendar: {
      slots: [
        { id: 'am', nameKey: 't' },
        { id: 'pm', nameKey: 't' },
      ],
    },
    combat: {
      attackStat: 'b',
      healthStat: 'a',
      dice: { count: 1, sides: 3 },
      damageToEnemy: 1,
      damageToPlayer: 1,
    },
    sections,
  };
}

type Json = Record<string, unknown>;

/**
 * A random story with what was added to the format later: conditions on effects and on first
 * visits, thresholds on the calendar, groups of choices. The same seed gives the same story.
 */
export function randomStoryWithAdditions(seed: number, size?: number): Json {
  const story = randomStory(seed, size);
  // A sequence of its own, so that the story underneath stays the one of the seed.
  const random = source(seed ^ 0x5eed);
  const sections = story.sections as Record<string, Json>;
  const names = Object.keys(sections);

  const simple = (): Json =>
    random.pick([
      { type: 'firstVisit' },
      { type: 'firstVisitEver' },
      { type: 'visited', section: random.pick(names) },
      { type: 'keyword', keyword: random.pick(['k', 'w']) },
      { type: 'item', item: random.pick(['lamp', 'key']) },
      { type: 'stat', stat: random.pick(['a', 'b']), atLeast: random.next(4) },
      { type: 'day', atLeast: 1 + random.next(2) },
      { type: 'timeSlot', slot: random.pick(['am', 'pm']) },
      { type: 'secretDiscovered', secret: 'x' },
      { type: 'lastEnding', ending: random.pick(['e0', 'e1']) },
    ]);
  const condition = (): Json =>
    random.chance(70)
      ? simple()
      : random.pick([
          { type: 'not', condition: simple() },
          { type: 'all', of: [simple(), simple()] },
          { type: 'any', of: [simple(), { type: 'not', condition: simple() }] },
        ]);

  const extra = (): Json =>
    random.pick([
      { type: 'addKeyword', keyword: random.pick(['k', 'w']) },
      { type: 'addItem', item: random.pick(['lamp', 'key']) },
      { type: 'changeStat', stat: random.pick(['a', 'b']), by: random.chance(50) ? 1 : -1 },
      { type: 'removeKeyword', keyword: random.pick(['k', 'w']) },
      { type: 'advanceTime' },
    ]);
  const effects = (list: unknown): unknown[] => {
    const all = [...(list as Json[]), ...(random.chance(25) ? [extra()] : [])];
    return all.map((effect) => (random.chance(40) ? { ...effect, when: condition() } : effect));
  };

  for (const [name, section] of Object.entries(sections)) {
    if (section.type === 'ending') {
      continue;
    }
    section.onEnter = effects(section.onEnter);
    for (const way of ['success', 'failure', 'victory', 'defeat', 'flee']) {
      const outcome = section[way] as Json | undefined;
      if (outcome) {
        outcome.effects = effects(outcome.effects);
      }
    }
    if (section.type === 'choices') {
      const choices = section.choices as Json[];
      // Ways that stay or go back, so that places are entered again and time passes.
      if (random.chance(45)) {
        choices.push({
          id: 'stay',
          textKey: 't',
          to: name,
          effects: [{ type: 'advanceTime' }],
        });
      }
      if (random.chance(40)) {
        choices.push({ id: 'back', textKey: 't', to: random.pick(names), effects: [] });
      }
      choices.forEach((choice, i) => {
        choice.effects = effects(choice.effects);
        if (random.chance(i > 0 ? 35 : 5)) {
          choice.when = condition();
        }
        if (random.chance(40)) {
          choice.group = random.pick(['g', 'h']);
        }
      });
    }
  }

  const triggers = Array.from({ length: random.next(3) }, (_, i) => ({
    id: `t${i}`,
    atLeast: {
      day: 1 + random.next(2),
      ...(random.chance(60) && { slot: random.pick(['am', 'pm']) }),
    },
    to: random.pick(names.slice(1)),
  }));
  const calendar = story.calendar as Json;
  return {
    ...story,
    calendar: { ...calendar, triggers },
    groups: [
      { id: 'g', titleKey: 't' },
      { id: 'h', titleKey: 't' },
    ],
  };
}

/**
 * A random story with additions, cut into chapters: ways back stay in the chapter or go on to the
 * next, ways on go to the start of the chapter they lead to, and each chapter carries a few things,
 * whole or lowered. Nothing else is put right: a condition may ask about what is left behind. In some
 * a stat and the items only grow, without end.
 */
export function randomStoryInChapters(seed: number): Json {
  const random = source(seed ^ 0xc4a9);
  const story = randomStoryWithAdditions(seed, 5 + random.next(7));
  const sections = story.sections as Record<string, Json>;
  const names = Object.keys(sections);

  const cuts = [0];
  const count = random.pick([2, 2, 3, 3, 4]);
  while (cuts.length < count && names.length - (cuts.at(-1) as number) > 2) {
    const last = cuts.at(-1) as number;
    cuts.push(last + 1 + random.next(Math.min(5, names.length - last - 1)));
  }
  const parts = cuts.map((from, i) => names.slice(from, cuts[i + 1]));
  const starts = parts.map((part, i) => (i === 0 ? 'start' : random.pick(part)));
  const partOf = (name: string) => parts.findIndex((part) => part.includes(name));

  const lead = (from: number, target: string): string => {
    const to = partOf(target);
    if (to === from) {
      return target;
    }
    if (to > from) {
      return starts[to] as string;
    }
    const next = starts[from + 1];
    return next !== undefined && random.chance(50) ? next : random.pick(parts[from] as string[]);
  };
  for (const [name, section] of Object.entries(sections)) {
    const part = partOf(name);
    section.chapter = `c${part}`;
    // Some chapters have an ending of their own.
    if (part < parts.length - 1 && name !== 'start' && random.chance(15)) {
      const { chapter, onEnter = [] } = section;
      sections[name] = { type: 'ending', textKey: 't', ending: 'e0', chapter, onEnter };
      continue;
    }
    const ways = [
      ...((section.choices as Json[] | undefined) ?? []),
      ...['success', 'failure', 'victory', 'defeat', 'flee'].flatMap((way) =>
        section[way] ? [section[way] as Json] : [],
      ),
    ];
    for (const way of ways) {
      way.to = lead(part, way.to as string);
    }
  }

  const carried = (kind: 'stat' | 'item', list: readonly string[]) =>
    list.flatMap((name): (string | Json)[] => {
      const form = random.next(3);
      if (form === 0) {
        return [];
      }
      const steps = Array.from({ length: 1 + random.next(2) }, () => 1 + random.next(3));
      return form === 1 ? [name] : [{ [kind]: name, steps }];
    });
  // The visits to a place are carried up to some chapter, through all those in between.
  const visits = names.map((name) => ({
    name,
    from: partOf(name),
    to: random.chance(60) ? partOf(name) : partOf(name) + 1 + random.next(3),
  }));
  const chapters = parts.map((_, i) => ({
    id: `c${i}`,
    titleKey: 't',
    start: starts[i],
    ...(i > 0 && {
      carries: {
        stats: carried('stat', ['a', 'b']),
        items: carried('item', ['lamp', 'key']),
        keywords: ['k', 'w'].filter(() => random.chance(50)),
        calendar: random.chance(50),
        visited: visits.flatMap(({ name, from, to }) => (from < i && i <= to ? [name] : [])),
      },
    }),
  }));
  if (random.chance(35)) {
    growWithoutEnd(story);
  }
  return { ...story, chapters };
}

/** Takes the limits off the stat `b` and the items, and makes what lowers them raise them. */
function growWithoutEnd(story: Json): void {
  const grow = (list: Json[] = []) => {
    for (const effect of list) {
      if (effect.type === 'changeStat' && effect.stat === 'b') {
        effect.by = 1;
      } else if (effect.type === 'removeItem') {
        effect.type = 'addItem';
      }
    }
  };
  delete (story.stats as Record<string, Json>).b?.max;
  for (const item of Object.values(story.items as Record<string, Json>)) {
    delete item.max;
  }
  for (const section of Object.values(story.sections as Record<string, Json>)) {
    grow(section.onEnter as Json[]);
    for (const part of [...((section.choices as Json[]) ?? []), ...Object.values(section)]) {
      grow((part as Json | undefined)?.effects as Json[] | undefined);
    }
  }
}

/**
 * A random story, cut into chapters or not, with three stats more that take no part in its fights
 * and have no thresholds: one with a limit, one that may be below zero, one that only grows. They
 * are changed, asked about, tested with dice and carried.
 */
export function randomStoryWithNumbers(seed: number, inChapters: boolean): Json {
  const random = source(seed ^ 0x7a11);
  const story = inChapters
    ? randomStoryInChapters(seed)
    : randomStoryWithAdditions(seed, 5 + random.next(5));
  const names = ['c', 'd', 'g'];
  const most = [3 + random.next(3), 2, 4];
  Object.assign(story.stats as Json, {
    c: { nameKey: 't', initial: random.next(3), max: most[0] },
    d: { nameKey: 't', initial: 0, min: -2, max: most[1] },
    g: { nameKey: 't', initial: random.next(2) },
  });

  const asked = (): Json => {
    const at = random.next(3);
    const value = random.next((most[at] as number) + 1) - (at === 1 ? 1 : 0);
    const bound = random.pick([
      { atLeast: value },
      { atMost: value },
      { atLeast: value, atMost: value + random.next(2) },
    ]);
    return { type: 'stat', stat: names[at], ...bound };
  };
  /** Some of what was asked, and a number too: together, one of the two, or the number alone. */
  const mixed = (when: unknown): Json => {
    const one = random.chance(25) ? { type: 'not', condition: asked() } : asked();
    return when === undefined || random.chance(20)
      ? one
      : {
          type: random.pick(['all', 'any']),
          of: random.pick([
            [when, one],
            [one, when],
          ]),
        };
  };
  /** Something that is not a number, by which a number may change or not. */
  const other = (): Json =>
    random.pick([
      { type: 'keyword', keyword: random.pick(['k', 'w']) },
      { type: 'item', item: random.pick(['lamp', 'key']), atLeast: 1 },
      { type: 'not', condition: { type: 'keyword', keyword: random.pick(['k', 'w']) } },
    ]);
  const change = (): Json => {
    const stat = random.pick(names);
    const by = stat === 'g' || random.chance(50) ? 1 + random.next(2) : -1 - random.next(2);
    const effect = random.chance(20)
      ? { type: 'setStat', stat, value: random.next(4) - (stat === 'd' ? 2 : 0) }
      : { type: 'changeStat', stat, by };
    return random.chance(45)
      ? { ...effect, when: random.pick([mixed(undefined), other(), mixed(other())]) }
      : effect;
  };
  const effects = (list: unknown): Json[] => {
    const all = ((list as Json[] | undefined) ?? []).map((effect) =>
      random.chance(20) ? { ...effect, when: mixed(effect.when) } : effect,
    );
    const more = Array.from({ length: random.pick([0, 0, 1, 1, 2]) }, change);
    return random.chance(50) ? [...all, ...more] : [...more, ...all];
  };

  for (const section of Object.values(story.sections as Record<string, Json>)) {
    section.onEnter = effects(section.onEnter);
    if (section.type === 'check' && random.chance(70)) {
      const dice = { count: 1 + random.next(3), sides: 2 + random.next(3) };
      const stat = random.pick(names);
      section.check = random.chance(50)
        ? { rule: 'roll-under', dice, stat, modifier: random.next(7) - 3 }
        : { rule: 'roll-over', dice, stat, difficulty: 2 + random.next(8) };
    }
    const ways = ['success', 'failure', 'victory', 'defeat', 'flee'].map((way) => section[way]);
    for (const way of [...((section.choices as Json[] | undefined) ?? []), ...ways]) {
      if (way) {
        (way as Json).effects = effects((way as Json).effects);
      }
    }
    for (const choice of (section.choices as Json[] | undefined) ?? []) {
      if (random.chance(35)) {
        choice.when = mixed(choice.when);
        if (random.chance(30)) {
          choice.lockedTextKey = 't';
        }
      }
    }
  }
  for (const { carries } of (story.chapters as { carries?: { stats: unknown[] } }[]) ?? []) {
    for (const stat of names) {
      const form = random.next(3);
      if (carries && form > 0) {
        const steps = Array.from({ length: 1 + random.next(2) }, () => random.next(4));
        carries.stats.push(form === 1 ? stat : { stat, steps });
      }
    }
  }
  return story;
}

/**
 * Any of the stories above with what came after it: choices hidden for a reason of their own, and
 * time that goes on to a given moment in place of some of the slots it let pass.
 */
export function withLaterAdditions(story: Json, seed: number): Json {
  const random = source(seed ^ 0x1a7e);
  const names = Object.keys(story.sections as Json);
  const stats = Object.keys(story.stats as Json);
  const moment = () => ({
    day: 1 + random.next(4),
    ...(random.chance(60) && { slot: random.pick(['am', 'pm']) }),
  });
  const shown = (): Json => {
    const one = random.pick<Json>([
      { type: 'timeSlot', slot: random.pick(['am', 'pm']) },
      { type: 'day', atLeast: 1 + random.next(4) },
      { type: 'day', atMost: 1 + random.next(3) },
      { type: 'firstVisit' },
      { type: 'keyword', keyword: random.pick(['k', 'w']) },
      { type: 'item', item: random.pick(['lamp', 'key']) },
      { type: 'visited', section: random.pick(names) },
      { type: 'stat', stat: random.pick(stats), atLeast: random.next(4) },
    ]);
    return random.chance(30) ? { type: 'not', condition: one } : one;
  };
  const effects = (list: unknown): Json[] =>
    ((list as Json[] | undefined) ?? []).map((effect) =>
      effect.type === 'advanceTime' && random.chance(60)
        ? {
            type: 'advanceTo',
            ...moment(),
            ...(effect.when !== undefined && { when: effect.when }),
          }
        : effect,
    );

  for (const section of Object.values(story.sections as Record<string, Json>)) {
    section.onEnter = effects(section.onEnter);
    const choices = (section.choices as Json[] | undefined) ?? [];
    const ways = ['success', 'failure', 'victory', 'defeat', 'flee'].map((way) => section[way]);
    for (const way of [...choices, ...ways]) {
      if (way) {
        (way as Json).effects = effects((way as Json).effects);
      }
    }
    choices.forEach((choice, i) => {
      if (random.chance(i > 0 ? 40 : 10)) {
        choice.showWhen = shown();
      }
      if (choice.showWhen && random.chance(50)) {
        choice.lockedTextKey = 't';
      }
    });
  }
  return story;
}
