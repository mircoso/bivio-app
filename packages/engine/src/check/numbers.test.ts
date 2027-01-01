/**
 * The stats followed by themselves: the exploration must find what it finds with every value in the
 * states, and what a plain search of the engine finds, which shares nothing with it.
 */
import { describe, expect, it } from 'vitest';
import { holds } from '../conditions';
import { emptyMemory } from '../memory';
import { parseStory } from '../parse';
import type { Condition, Story } from '../schema';
import type { Action, GameState } from '../state';
import { everyThrow, keyOf, plain, plainSearch } from '../testing/plain-search';
import { randomStoryWithNumbers } from '../testing/random-story';
import { choice, choices, ending, rawStory } from '../testing/story';
import { askedStats, type TextCondition } from './abstraction';
import { riggedEngine } from './dice';
import { explore, type ExplorationResult } from './explore';
import { apartStats } from './numbers';

const list = (names: Iterable<string>) => [...names].sort();
const apartIn = (story: Story) =>
  apartStats(story, askedStats(story)).map(({ name, values }) => ({ name, values }));

/** All that is found but for the games given as examples, and for how the states are counted. */
const verdict = (result: ExplorationResult) => ({
  findings: list(
    result.findings.map(({ level, code, location }) => `${level} ${code} ${location.path}`),
  ),
  complete: result.complete,
  counted: result.counted,
  chapters: result.chapters?.map(({ counted, entriesCounted, seen, complete }) => [
    counted,
    entriesCounted,
    seen,
    complete,
  ]),
  entered: list(result.entered),
  open: list(result.open),
  shut: list(result.shut),
  stuck: list(result.stuck),
  ends: list(result.ends),
  spans: list(
    [...result.spans].flatMap(([section, spans]) =>
      [...spans].map(
        ([stat, { least, most, orMore }]) => `${section} ${stat} ${least} ${most} ${orMore}`,
      ),
    ),
  ),
});

/** The conditions of the choices of a story, as if they were those of texts on other pages. */
function textsOf(story: Story, seed: number): TextCondition[] {
  const sections = Object.entries(story.sections);
  return sections.flatMap(([, { type, chapter }], i) => {
    const near = sections.filter(([, other]) => other.chapter === chapter);
    const section = sections[i]?.[1];
    const conditions =
      type === 'choices' && section?.type === 'choices'
        ? section.choices.flatMap(({ when }) => (when ? [when] : []))
        : [];
    return conditions.flatMap((when, j): TextCondition[] => {
      const on = near[(seed + i * 3 + j) % near.length]?.[0] as string;
      const never: Condition = { type: 'not', condition: when };
      return [
        { section: on, condition: when },
        { section: on, condition: never },
      ];
    });
  });
}

/** Follows the game given as an example of a dead end, as far as it goes. */
function follow(story: Story, actions: string): GameState {
  const { engine, reduce } = riggedEngine(story);
  let state = engine.start({ seed: 0, memory: emptyMemory(story.id) });
  for (const step of actions === 'the start' ? [] : actions.split(' > ')) {
    const [type = '', outcome = ''] = step.replace(')', '').split(' (');
    const action = engine
      .actions(state)
      .find((open) => (open.type === 'choose' ? open.choice === step : open.type === type)) as
      Action | undefined;
    expect(action, `"${step}" in "${actions}"`).toBeDefined();
    const before = state;
    const after = everyThrow(story, before, action as Action)
      .map((dice) => reduce(before, action as Action, dice))
      .find(({ lastRoll }) =>
        lastRoll?.kind === 'check'
          ? lastRoll.success === (outcome === 'success')
          : lastRoll?.kind !== 'combat-round' ||
            { won: 'enemy', lost: 'hero', even: null }[outcome] === lastRoll.damaged,
      );
    expect(after, `"${step}" in "${actions}"`).toBeDefined();
    state = after as GameState;
  }
  return state;
}

/** Whether an ending can be reached from a state: null when it takes too long to tell. */
function canEnd(story: Story, from: GameState): boolean | null {
  const { engine, reduce } = riggedEngine(story);
  const found = new Map([[keyOf(plain(from)), from]]);
  for (const state of found.values()) {
    if (state.status === 'ended') {
      return true;
    }
    for (const action of engine.actions(state) as Action[]) {
      for (const dice of everyThrow(story, state, action)) {
        const after = plain(reduce(state, action, dice));
        found.set(keyOf(after), found.get(keyOf(after)) ?? after);
      }
    }
    if (found.size > 5000) {
      return null;
    }
  }
  return false;
}

describe('the stats followed by themselves', () => {
  it.each([
    ['in one piece', false, 1],
    ['in chapters', true, 100_001],
  ])(
    'give what every value in the states gives, on random stories %s',
    (_, inChapters, first) => {
      const seen = { stats: 0, fewer: 0, locks: 0, shut: 0, stuck: 0, never: 0, grown: 0 };
      for (let seed = first; seed < first + 750; seed += 1) {
        const story = parseStory(randomStoryWithNumbers(seed, inChapters));
        const apart = explore(story, 1_000_000, new Set());
        const within = explore(story, 1_000_000, new Set(), { apart: false });

        expect(verdict(apart), `seed ${seed}`).toEqual(verdict(within));
        expect(within.counted).toBe(within.states);
        const codes = new Set(apart.findings.map(({ code }) => code));
        seen.stats += apartIn(story).length;
        seen.fewer += apart.states * 2 < within.states ? 1 : 0;
        seen.locks += codes.has('soft-lock') ? 1 : 0;
        seen.shut += codes.has('choice-never-available') ? 1 : 0;
        seen.never += codes.has('section-never-entered') ? 1 : 0;
        seen.stuck += apart.stuck.size > 0 ? 1 : 0;
        seen.grown += [...apart.spans.values()].some((all) =>
          [...all.values()].some(({ orMore }) => orMore),
        )
          ? 1
          : 0;
      }
      // The stories are not all sound, and following the stats spares something.
      expect(seen.stats).toBeGreaterThan(1250);
      for (const [what, times] of Object.entries(seen)) {
        expect(times, what).toBeGreaterThan(20);
      }
    },
    600_000,
  );

  it('give what a plain search of the engine gives, and dead ends that are', () => {
    const seen = { compared: 0, locks: 0, followed: 0 };
    for (let seed = 200_001; seed <= 200_750; seed += 1) {
      const story = parseStory(randomStoryWithNumbers(seed, seed % 2 === 0));
      const whole = plainSearch(story, 20_000);
      if (!whole) {
        continue;
      }
      const result = explore(story, 1_000_000, new Set());
      const at = `seed ${seed}`;
      const locks = result.findings.filter(({ code }) => code === 'soft-lock');

      expect(list(result.entered), at).toEqual(list(whole.entered));
      expect(list(result.open), at).toEqual(list(whole.open));
      expect(list(locks.map(({ location }) => location.path)), at).toEqual(
        list([...whole.locked].map((name) => `sections.${name}`)),
      );
      for (const { details, location } of locks) {
        if (details.memory === 'a first game') {
          const state = follow(story, details.actions as string);
          expect(`sections.${state.sectionId}`, at).toBe(location.path);
          expect(canEnd(story, state), at).not.toBe(true);
          seen.followed += 1;
        }
      }
      seen.compared += 1;
      seen.locks += locks.length > 0 ? 1 : 0;
    }
    expect(seen.compared).toBeGreaterThan(350);
    expect(seen.locks).toBeGreaterThan(50);
    expect(seen.followed).toBeGreaterThan(100);
  }, 600_000);

  it.each([
    ['roll-under', { modifier: 2 }],
    ['roll-over', { difficulty: 12 }],
  ])('are asked what a throw of several dice with its modifier asks: %s', (rule, by) => {
    // Two dice of four faces, and only with four coins can the worst or the best throw do: then,
    // and never before, the pit is where one may end up.
    const raw = rawStory(
      {
        start: choices([
          choice('earn', 'start', { effects: [{ type: 'changeStat', stat: 'coins', by: 1 }] }),
          choice('try', 'try'),
        ]),
        try: {
          type: 'check',
          textKey: 't',
          check: { rule, dice: { count: 2, sides: 4 }, stat: 'coins', ...by },
          success: { to: 'pit' },
          failure: { to: 'won' },
        },
        pit: choices([choice('wait', 'pit')]),
        won: ending('victory'),
      },
      { stats: { coins: { nameKey: 't', initial: 0, max: 4 } } },
    );
    const story = parseStory(raw);
    const { findings, spans, states } = explore(story, 1000, new Set());
    expect(apartIn(story)).toHaveLength(1);
    expect(states).toBe(4);
    expect(findings.map(({ code, location }) => `${code} ${location.path}`)).toEqual([
      'soft-lock sections.pit',
    ]);
    expect(findings[0]?.details.actions).toBe('earn > earn > earn > earn > try > roll (success)');
    expect(spans.get('start')?.get('coins')).toMatchObject({ least: 0, most: 4 });
  });

  it('give the texts that some state shows, as a plain search sees them', () => {
    const seen = { compared: 0, read: 0, never: 0 };
    for (let seed = 300_001; seed <= 300_500; seed += 1) {
      const story = parseStory(randomStoryWithNumbers(seed, seed % 2 === 0));
      const texts = textsOf(story, seed);
      const shown = new Set<number>();
      // A page from which a threshold takes the reader away is read all the same.
      const whole = plainSearch(story, 20_000, (state) => {
        texts.forEach(({ section, condition }, i) => {
          if (state.sectionId === section && holds(story, state, condition)) {
            shown.add(i);
          }
        });
      });
      if (!whole || texts.length === 0) {
        continue;
      }
      const places = [...shown].sort((a, b) => a - b);
      for (const apart of [true, false]) {
        const { read } = explore(story, 1_000_000, new Set(), { texts, apart });
        expect(
          [...read].sort((a, b) => a - b),
          `seed ${seed}`,
        ).toEqual(places);
      }
      seen.compared += 1;
      seen.read += places.length;
      seen.never += texts.filter(
        ({ section }, i) => whole.entered.has(section) && !shown.has(i),
      ).length;
    }
    expect(seen.compared).toBeGreaterThan(200);
    expect(seen.read).toBeGreaterThan(500);
    expect(seen.never).toBeGreaterThan(100);
  }, 600_000);
});
