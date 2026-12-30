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
