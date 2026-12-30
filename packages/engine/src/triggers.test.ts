import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import { parseStory } from './parse';
import { loadSave, serializeSave } from './save';
import type { Action, GameState } from './state';
import type { Engine } from './engine';
import { engineFor, pick } from './testing/engine';
import { choice, choices, combatRules, ending, rawStory } from './testing/story';

const next: Action = { type: 'continue' };
const change = (stat: string, by: number) => ({ type: 'changeStat', stat, by });
const set = (stat: string, value: number) => ({ type: 'setStat', stat, value });
const atZero = (to: string, initial = 1) => ({
  nameKey: 'n',
  initial,
  triggers: [{ atMost: 0, to }],
});

/** Follows every pending redirect, as a reader pressing continue would. */
function follow(engine: Engine, state: GameState): GameState {
  let current = state;
  for (let i = 0; current.pendingSectionId !== null; i += 1) {
    expect(i).toBeLessThan(10);
    current = engine.reduce(current, next);
  }
  return current;
}

describe('two thresholds reached by the same action', () => {
  // Resistance at 0 is a collapse the hero gets up from; no days left ends the story.
  const resistance = atZero('collapse', 2);
  const days = atZero('tenth_day', 1);
  const sections = {
    start: choices([
      choice('march', 'road', { effects: [change('resistance', -2), change('days', -1)] }),
    ]),
    road: choices([choice('arrive', 'won')]),
    collapse: choices([choice('rise', 'road', { effects: [set('resistance', 6)] })]),
    tenth_day: ending('defeat'),
    won: ending('victory'),
  };
  const orders = [
    ['resistance declared first', { resistance, days }],
    ['days declared first', { days, resistance }],
  ] as const;

  it.each(orders)('never lets the story be won with no days left (%s)', (_label, stats) => {
    const engine = engineFor(sections, { stats });

    const state = follow(engine, engine.replay({ seed: 1 }, [pick('march')]));

    expect(state).toMatchObject({
      status: 'ended',
      sectionId: 'tenth_day',
      pendingSectionId: null,
      stats: { days: 0 },
      memory: { endings: ['defeat'] },
    });
    expect(state.visited).not.toContain('won');
  });

  it('are served one at a time, in the order the stats are declared', () => {
    const engine = engineFor(sections, { stats: { resistance, days } });
    const marched = engine.replay({ seed: 1 }, [pick('march')]);

    expect(marched.pendingSectionId).toBe('collapse');
    expect(engine.reduce(marched, next)).toMatchObject({
      sectionId: 'collapse',
      pendingSectionId: 'tenth_day',
    });
  });

  it('end the story at once when the first one declared leads to an ending', () => {
    const engine = engineFor(sections, { stats: { days, resistance } });
    const marched = engine.replay({ seed: 1 }, [pick('march')]);

    expect(marched.pendingSectionId).toBe('tenth_day');
    const ended = engine.reduce(marched, next);
    expect(ended).toMatchObject({ status: 'ended', pendingSectionId: null });
    expect(ended.visited).not.toContain('collapse');
  });

  it('drop the second one when the first section brought its stat back', () => {
    const restoring = {
      ...sections,
      collapse: choices([choice('rise', 'road')], {
        onEnter: [set('resistance', 6), set('days', 3)],
      }),
    };
    const engine = engineFor(restoring, { stats: { resistance, days } });

    const state = engine.replay({ seed: 1 }, [pick('march'), next]);

    expect(state).toMatchObject({ sectionId: 'collapse', pendingSectionId: null });
    expect(engine.actions(state)).toEqual([pick('rise')]);
  });

  it('survive saving and loading between the two redirects', () => {
    const engine = engineFor(sections, { stats: { resistance, days } });
    const between = engine.replay({ seed: 1 }, [pick('march'), next]);

    const loaded = loadSave(engine.story, serializeSave(between));

    expect(loaded).toEqual(between);
    expect(engine.reduce(loaded, next)).toMatchObject({ status: 'ended', sectionId: 'tenth_day' });
  });

  it('are tried in the order one stat declares its thresholds', () => {
    const alarm = (triggers: object[]) => ({ alarm: { nameKey: 'n', initial: 0, triggers } });
    const caught = { atLeast: 10, to: 'caught' };
    const warned = { atLeast: 5, to: 'warned' };
    const story = {
      start: choices([choice('run', 'start', { effects: [change('alarm', 12)] })]),
      caught: choices([choice('on', 'start')]),
      warned: choices([choice('on', 'start')]),
    };
    const first = (triggers: object[]) =>
      engineFor(story, { stats: alarm(triggers) }).replay({ seed: 1 }, [pick('run')])
        .pendingSectionId;

    expect(first([caught, warned])).toBe('caught');
    expect(first([warned, caught])).toBe('warned');
  });
});

describe('a threshold that keeps holding', () => {
  const stats = { energy: atZero('rest', 1), money: atZero('broke', 1) };
  const tire = change('energy', -1);
  const spend = change('money', -1);
  const sections = {
    start: choices([
      choice('work', 'street', { effects: [tire] }),
      choice('both', 'street', { effects: [tire, spend] }),
    ]),
    street: choices([
      choice('walk', 'square'),
      choice('sleep', 'square', {
        effects: [set('energy', 3), set('money', 3)],
      }),
    ]),
    square: choices([choice('walk', 'street')]),
    // Neither section restores anything by itself.
    rest: choices([
      choice('leave', 'street'),
      choice('nap', 'square', {
        effects: [set('energy', 3)],
      }),
    ]),
    broke: choices([choice('leave', 'street')]),
  };
  const engine = engineFor(sections, { stats });
  const run = (...actions: Action[]) => engine.replay({ seed: 1 }, actions);

  it('does not send the reader again while inside its own section', () => {
    const state = run(pick('work'), next);

    expect(state).toMatchObject({ sectionId: 'rest', pendingSectionId: null });
    expect(engine.actions(state)).toEqual([pick('leave'), pick('nap')]);
  });

  it('sends the reader back after they leave without putting it right', () => {
    const state = run(pick('work'), next, pick('leave'));

    expect(state).toMatchObject({ sectionId: 'street', pendingSectionId: 'rest' });
  });

  it('stops as soon as the stat leaves the range', () => {
    const state = run(pick('work'), next, pick('nap'), pick('walk'));

    expect(state).toMatchObject({ sectionId: 'street', pendingSectionId: null });
  });

  it('visits each section once when two sections cannot put anything right', () => {
    const first = run(pick('both'));
    const second = engine.reduce(first, next);
    const third = engine.reduce(second, next);

    expect([first.pendingSectionId, second.pendingSectionId]).toEqual(['rest', 'broke']);
    expect(third).toMatchObject({ sectionId: 'broke', pendingSectionId: null });
    expect(engine.actions(third)).toEqual([pick('leave')]);
  });

  it('applies from the start of the story', () => {
    const exhausted = engineFor(sections, {
      stats: { energy: atZero('rest', 0), money: atZero('broke', 1) },
    });

    expect(exhausted.start({ seed: 1 })).toMatchObject({
      sectionId: 'start',
      pendingSectionId: 'rest',
    });
  });

  it('after a lost fight waits for the defeat section to be left', () => {
    const health = { nameKey: 'n', initial: 2, triggers: [{ atMost: 0, to: 'collapse' }] };
    const fighting = engineFor(
      {
        start: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 'n', attack: 7, health: 8 },
          victory: { to: 'camp' },
          defeat: { to: 'prison' },
        },
        prison: choices([choice('escape', 'camp')]),
        camp: choices([choice('rest', 'prison')]),
        collapse: ending('defeat'),
      },
      {
        combat: combatRules,
        stats: { health, skill: { nameKey: 'n', initial: 7 } },
      },
    );
    // With seed 42 the first round goes to the enemy.
    const lost = fighting.replay({ seed: 42 }, [{ type: 'attack' }]);

    expect(lost).toMatchObject({ sectionId: 'prison', pendingSectionId: null });
    expect(fighting.reduce(lost, pick('escape'))).toMatchObject({
      sectionId: 'camp',
      pendingSectionId: 'collapse',
    });
  });

  it('refuses a save whose redirects do not agree with the pending section', () => {
    const state = run(pick('work'));
    const broken = [
      { redirects: [] },
      { redirects: ['broke'] },
      { redirects: ['rest', 'rest'] },
      { redirects: ['gone', 'rest'] },
      { pendingSectionId: null },
    ];

    for (const change of broken) {
      expect(() => loadSave(engine.story, serializeSave({ ...state, ...change }))).toThrowError(
        expect.objectContaining({ code: 'incompatible-save' }),
      );
    }
  });
});

describe('stat names', () => {
  it('must start with a letter, so that their declaration order is kept', () => {
    const stats = { '2': { nameKey: 'n', initial: 1 } };

    expect(() => parseStory(rawStory({ start: ending('victory') }, { stats }))).toThrow(
      StoryFormatError,
    );
  });
});
