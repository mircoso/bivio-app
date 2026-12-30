/** The road travelled, the number of the run, and what forgetting does to them. */
import { describe, expect, it } from 'vitest';
import { forgetDiscoveries, mergeMemory, rememberRun, resumeGame } from './memory';
import { parseStory } from './parse';
import type { GameMemory, GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { choice, choices, combatRules, d6, ending, rawStory } from './testing/story';

const sections = {
  start: {
    type: 'input',
    textKey: 'section.text',
    variable: 'name',
    next: { to: 'hall' },
  },
  hall: choices([
    choice('wait', 'hall'),
    choice('climb', 'ledge'),
    choice('shed', 'shed'),
    choice('out', 'won'),
  ]),
  shed: choices([choice('back', 'hall')]),
  ledge: {
    type: 'check',
    textKey: 'section.text',
    check: { rule: 'roll-under', dice: d6(1), stat: 'skill' },
    success: { to: 'hall' },
    failure: { to: 'hall' },
  },
  won: ending('victory'),
};
const engine = engineFor(sections, { variables: { name: {} } });

const play = (state: GameState, ...ids: string[]) =>
  ids.reduce((current, id) => engine.reduce(current, pick(id)), state);
const started = (memory?: GameMemory) =>
  engine.reduce(engine.start({ seed: 1, ...(memory && { memory }) }), {
    type: 'answer',
    value: 'Ada',
  });

describe('the passages of a game', () => {
  it('are none when it starts', () => {
    const state = engine.start({ seed: 1 });

    expect(state.passages).toEqual([]);
    expect(state.memory.passages).toEqual([]);
  });

  it('are recorded with the way taken, once each, in the order first travelled', () => {
    const state = play(started(), 'shed', 'back', 'wait', 'wait', 'shed');

    expect(state.passages).toEqual([
      ['start', 'next', 'hall'],
      ['hall', 'shed', 'shed'],
      ['shed', 'back', 'hall'],
      ['hall', 'wait', 'hall'],
    ]);
    expect(state.memory.passages).toEqual(state.passages);
  });

  it('name the outcome of a check', () => {
    const state = engine.reduce(play(started(), 'climb'), { type: 'roll' });
    const outcome = state.lastRoll?.kind === 'check' && state.lastRoll.success;

    expect(state.passages.at(-1)).toEqual(['ledge', outcome ? 'success' : 'failure', 'hall']);
  });

  it('name the outcomes of a combat and the redirect of a threshold', () => {
    const fight = engineFor(
      {
        start: choices([
          choice('fight', 'dog'),
          choice('hurt', 'start', { effects: [{ type: 'setStat', stat: 'money', value: 0 }] }),
        ]),
        dog: {
          type: 'combat',
          textKey: 'section.text',
          enemy: { nameKey: 'enemy.dog', attack: 0, health: 1 },
          victory: { to: 'won' },
          defeat: { to: 'won' },
          flee: { to: 'start' },
        },
        broke: ending('defeat'),
        won: ending('victory'),
      },
      {
        combat: combatRules,
        stats: {
          health: { nameKey: 'stat.health', initial: 10 },
          skill: { nameKey: 'stat.skill', initial: 30 },
          money: { nameKey: 'stat.money', initial: 5, triggers: [{ atMost: 0, to: 'broke' }] },
        },
      },
    );
    const at = fight.start({ seed: 1 });

    const fled = fight.reduce(fight.reduce(at, pick('fight')), { type: 'flee' });
    const won = fight.reduce(fight.reduce(at, pick('fight')), { type: 'attack' });
    const broke = fight.reduce(fight.reduce(at, pick('hurt')), { type: 'continue' });

    expect(fled.passages.at(-1)).toEqual(['dog', 'flee', 'start']);
    expect(won.passages.at(-1)).toEqual(['dog', 'victory', 'won']);
    expect(broke.passages).toEqual([
      ['start', 'hurt', 'start'],
      ['start', '@redirect', 'broke'],
    ]);
  });
});

describe('the number of a run', () => {
  it('counts the games started, whether finished or not', () => {
    const first = started();
    const second = started(first.memory);
    const third = started(second.memory);

    expect([first.run, second.run, third.run]).toEqual([1, 2, 3]);
    expect(third.memory.runs).toBe(3);
  });

  it('keeps the passages of earlier runs in the memory only', () => {
    const first = play(started(), 'shed');
    const second = engine.start({ seed: 2, memory: first.memory });

    expect(second.passages).toEqual([]);
    expect(second.memory.passages).toEqual(first.passages);
  });
});

describe('joining memories', () => {
  const memory = (over: Partial<GameMemory>): GameMemory => ({
    storyId: 'sample',
    endings: [],
    secrets: [],
    visited: [],
    passages: [],
    runs: 0,
    era: 0,
    untraced: [],
    ...over,
  });

  it('unites passages and keeps the larger count of runs', () => {
    const older = memory({ passages: [['a', 'x', 'b']], runs: 4 });
    const newer = memory({
      passages: [
        ['a', 'x', 'b'],
        ['b', 'y', 'c'],
      ],
      runs: 2,
    });

    expect(mergeMemory(older, newer)).toMatchObject({
      passages: [
        ['a', 'x', 'b'],
        ['b', 'y', 'c'],
      ],
      runs: 4,
    });
  });

  it('takes the later era whole: what was forgotten does not come back', () => {
    const before = memory({ endings: ['victory'], visited: ['a'], era: 0, runs: 3 });
    const after = memory({ visited: ['b'], era: 1, runs: 1 });

    expect(mergeMemory(before, after)).toEqual(after);
    expect(mergeMemory(after, before)).toEqual(after);
  });

  it('records the road of the game, and ignores a game of a forgotten era', () => {
    const state = play(started(), 'shed');
    const forgotten = memory({ era: 1, visited: ['won'] });

    expect(rememberRun(memory({}), state).passages).toEqual(state.passages);
    expect(rememberRun(forgotten, state)).toEqual(forgotten);
  });

  it('records the places of the game even where its copy of the memory has lost them', () => {
    const state = play(started(), 'shed');
    const bare = { ...state, memory: memory({}) };

    const remembered = rememberRun(memory({}), bare);

    expect(remembered.visited).toEqual(['start', 'hall', 'shed']);
    expect(remembered.passages).toEqual(state.passages);
  });
});

describe('forgetting what was found', () => {
  const found = (): GameMemory => ({
    ...play(started(), 'out').memory,
    secrets: ['map'],
  });

  it('starts a new era with nothing but the count of runs', () => {
    const memory = found();

    expect(forgetDiscoveries(memory).memory).toEqual({
      storyId: 'sample',
      endings: [],
      secrets: [],
      visited: [],
      passages: [],
      runs: 1,
      era: 1,
      untraced: [],
    });
  });

  it('leaves the game in progress only what it has walked itself', () => {
    const earlier = found();
    const state = play(started(earlier), 'shed');

    const { memory, state: kept } = forgetDiscoveries(state.memory, state);

    expect(memory).toMatchObject({
      endings: [],
      secrets: [],
      visited: ['start', 'hall', 'shed'],
      passages: state.passages,
      runs: 2,
      era: 1,
    });
    expect(kept).toEqual({ ...state, memory });
  });

  it('resumes a game saved before with the memory as it now is', () => {
    const state = play(started(found()), 'shed');
    const now = forgetDiscoveries(found()).memory;

    const resumed = resumeGame(state, now);

    expect(resumed.memory).toMatchObject({ endings: [], secrets: [], era: 1 });
    expect(resumed.memory.visited).toEqual(['start', 'hall', 'shed']);
    expect(resumed.memory.passages).toEqual(state.passages);
    expect(resumed.visited).toEqual(state.visited);
  });

  it('resumes a game of the current era with everything found since', () => {
    const state = play(started(), 'shed');
    const since = { ...found(), runs: 5 };

    expect(resumeGame(state, since).memory).toMatchObject({
      endings: ['victory'],
      secrets: ['map'],
      runs: 5,
    });
  });
});

describe('a section title', () => {
  it('is a text key a section may declare', () => {
    const story = parseStory(rawStory({ start: ending('victory', { titleKey: 'place.door' }) }));

    expect(story.sections.start?.titleKey).toBe('place.door');
  });
});
