/** When the effects of an entry happen: the rules are on `onEnter` in the schema. */
import { describe, expect, it } from 'vitest';
import { loadSave, serializeSave } from './save';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, ending } from './testing/story';

const money = (by: number) => ({ type: 'changeStat', stat: 'money', by });
const health = (value: number) => ({ type: 'setStat', stat: 'health', value });

/** `health` at 0 sends the reader to `rest`. */
const stats = {
  health: {
    nameKey: 'stat.health',
    initial: 3,
    triggers: [{ atMost: 0, to: 'rest' }],
  },
  skill: { nameKey: 'stat.skill', initial: 7 },
  money: { nameKey: 'stat.money', initial: 5 },
};

const story = (sections: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  engineFor(
    {
      rest: choices([choice('wake', 'won')], { onEnter: [health(2), money(100)] }),
      won: ending('victory'),
      ...sections,
    },
    { stats, ...extra },
  );

describe('the effects of entering a section', () => {
  it('come after those of the way taken, and before thresholds are looked at', () => {
    const engine = story({
      start: choices([choice('go', 'trap', { effects: [health(1)] })]),
      trap: choices([choice('on', 'won')], {
        onEnter: [{ type: 'changeStat', stat: 'health', by: -1 }, money(1)],
      }),
    });

    const state = engine.reduce(engine.start({ seed: 1 }), pick('go'));

    // The page is entered and shown; the threshold it crossed waits for the reader to go on.
    expect(state).toMatchObject({ sectionId: 'trap', pendingSectionId: 'rest' });
    expect(state.stats).toMatchObject({ health: 0, money: 6 });
  });

  it('happen in the target of a threshold only when the reader arrives there', () => {
    const engine = story({
      start: choices([choice('go', 'trap')]),
      trap: choices([choice('on', 'won')], { onEnter: [health(0)] }),
    });

    const pending = engine.reduce(engine.start({ seed: 1 }), pick('go'));
    expect(pending.stats).toMatchObject({ health: 0, money: 5 });
    const rest = engine.reduce(pending, { type: 'continue' });

    expect(rest).toMatchObject({ sectionId: 'rest', pendingSectionId: null });
    expect(rest.stats).toMatchObject({ health: 2, money: 105 });
  });

  it('happen at the start of a game', () => {
    const engine = story({
      start: choices([choice('go', 'won')], { onEnter: [money(1)] }),
    });

    expect(engine.start({ seed: 1 }).stats.money).toBe(6);
  });

  it('happen in an ending, which a threshold they cross takes over', () => {
    const engine = story({
      start: choices([choice('go', 'bang')]),
      bang: ending('defeat', { onEnter: [health(0), money(1)] }),
    });

    const state = engine.reduce(engine.start({ seed: 1 }), pick('go'));

    expect(state).toMatchObject({ status: 'playing', pendingSectionId: 'rest' });
    expect(state.stats.money).toBe(6);
  });

  it('move the clock before anything that reads it', () => {
    const engine = story(
      {
        start: choices([choice('go', 'night')]),
        night: {
          type: 'choices',
          body: [{ textKey: 'night.late', when: { type: 'timeSlot', slot: 'afternoon' } }],
          onEnter: [{ type: 'advanceTime' }],
          choices: [choice('on', 'won')],
        },
      },
      { calendar },
    );

    const state = engine.reduce(engine.start({ seed: 1 }), pick('go'));

    expect(engine.text(state)).toEqual(['night.late']);
  });

  it('are not applied again by restoring a save', () => {
    const engine = story({
      start: choices([choice('go', 'trap')]),
      trap: choices([choice('on', 'won')], { onEnter: [money(1), health(0)] }),
    });
    const pending = engine.reduce(engine.start({ seed: 1 }), pick('go'));
    const rest = engine.reduce(pending, { type: 'continue' });

    for (const state of [pending, rest]) {
      expect(loadSave(engine.story, serializeSave(state))).toEqual(state);
    }
    expect(
      engine.reduce(loadSave(engine.story, serializeSave(pending)), { type: 'continue' }),
    ).toEqual(rest);
  });
});
