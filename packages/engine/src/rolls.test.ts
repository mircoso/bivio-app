import { describe, expect, it } from 'vitest';
import { EngineError } from './errors';
import type { Action } from './state';
import { engineFor, pick } from './testing/engine';
import { choice, choices, combatRules, d6, ending } from './testing/story';

// Seed 42 rolls 1, 5, 1, 6, 1, 4, 5, 6, 1, 4 (see rng.test.ts).
const SEED = 42;
const roll: Action = { type: 'roll' };
const attack: Action = { type: 'attack' };
const flee: Action = { type: 'flee' };

const done = ending('victory');
const lost = ending('defeat');

describe('skill checks', () => {
  const checked = (check: object) => {
    const engine = engineFor({
      start: {
        type: 'check',
        textKey: 't',
        check,
        success: { to: 'passed', effects: [{ type: 'changeStat', stat: 'money', by: 1 }] },
        failure: { to: 'failed', effects: [{ type: 'changeStat', stat: 'health', by: -1 }] },
      },
      passed: choices([choice('on', 'end')]),
      failed: choices([choice('on', 'end')]),
      end: done,
    });
    return { engine, state: engine.replay({ seed: SEED }, [roll]) };
  };
  const under = (extra: object = {}) => ({
    rule: 'roll-under',
    dice: d6(2),
    stat: 'skill',
    ...extra,
  });
  const over = (difficulty: number, extra: object = {}) => ({
    rule: 'roll-over',
    dice: d6(2),
    difficulty,
    ...extra,
  });

  it.each([
    ['roll-under the stat', under(), 6, 7, true],
    ['roll-under equal to the stat', under({ modifier: 1 }), 7, 7, true],
    ['roll-under pushed over the stat', under({ modifier: 2 }), 8, 7, false],
    ['roll-over reaching the difficulty', over(6), 6, 6, true],
    ['roll-over short of the difficulty', over(7), 6, 7, false],
    ['roll-over helped by a stat', over(11, { stat: 'money' }), 11, 11, true],
  ])('%s', (_label, check, total, target, success) => {
    const { state } = checked(check);

    expect(state.lastRoll).toEqual({ kind: 'check', dice: [1, 5], total, target, success });
    expect(state.sectionId).toBe(success ? 'passed' : 'failed');
    expect(state.stats).toMatchObject(success ? { money: 6, health: 10 } : { money: 5, health: 9 });
  });

  it('offers only the roll, and forgets it on the next action', () => {
    const { engine, state } = checked(under());

    expect(engine.actions(engine.start({ seed: SEED }))).toEqual([roll]);
    expect(engine.reduce(state, pick('on')).lastRoll).toBeNull();
    expect(state.rng).not.toBe(SEED);
  });
});

describe('combat', () => {
  // With seed 42 the first round is 6 + skill 7 = 13 for the hero against 7 + enemy attack.
  const fight = (
    enemy: { attack?: number; health?: number },
    extra: Record<string, unknown> = {},
    overrides: Record<string, unknown> = {},
  ) =>
    engineFor(
      {
        start: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 'enemy.wolf', attack: 5, health: 4, ...enemy },
          victory: { to: 'won', effects: [{ type: 'addKeyword', keyword: 'warned' }] },
          defeat: { to: 'fallen', effects: [{ type: 'changeStat', stat: 'money', by: -5 }] },
          ...extra,
        },
        won: done,
        fallen: lost,
        away: choices([choice('on', 'won')]),
      },
      { combat: combatRules, ...overrides },
    );

  it('starts with the enemy at full health', () => {
    expect(fight({}).start({ seed: SEED }).enemyHealth).toBe(4);
  });

  it.each([
    ['the hero hits', 5, 12, 'enemy', 2, 10],
    ['a tie hurts nobody', 6, 13, null, 4, 10],
    ['the enemy hits', 7, 14, 'hero', 4, 8],
  ])(
    '%s when the totals say so',
    (_label, enemyAttack, enemyTotal, damaged, enemyHealth, health) => {
      const state = fight({ attack: enemyAttack }).replay({ seed: SEED }, [attack]);

      expect(state.lastRoll).toEqual({
        kind: 'combat-round',
        heroDice: [1, 5],
        heroTotal: 13,
        enemyDice: [1, 6],
        enemyTotal,
        damaged,
      });
      expect(state).toMatchObject({ sectionId: 'start', enemyHealth, stats: { health } });
    },
  );

  it('is won when the enemy has no health left', () => {
    const state = fight({ health: 2 }).replay({ seed: SEED }, [attack]);

    expect(state).toMatchObject({
      sectionId: 'won',
      status: 'ended',
      enemyHealth: null,
      keywords: ['warned'],
      lastRoll: { kind: 'combat-round', damaged: 'enemy' },
    });
  });

  it('is lost when the hero has no health left, ignoring the depleted-stat section', () => {
    const stats = {
      health: { nameKey: 'n', initial: 2, triggers: [{ atMost: 0, to: 'away' }] },
      skill: { nameKey: 'n', initial: 7 },
      money: { nameKey: 'n', initial: 5 },
    };
    const state = fight({ attack: 7 }, {}, { stats }).replay({ seed: SEED }, [attack]);

    expect(state).toMatchObject({
      sectionId: 'fallen',
      pendingSectionId: null,
      stats: { health: 0, money: 0 },
      memory: { endings: ['defeat'] },
    });
  });

  it('can be fled only where the story allows it', () => {
    const escape = {
      flee: { to: 'away', effects: [{ type: 'changeStat', stat: 'health', by: -1 }] },
    };
    const open = fight({}, escape);
    const closed = fight({});

    expect(open.actions(open.start({ seed: SEED }))).toEqual([attack, flee]);
    expect(open.replay({ seed: SEED }, [flee])).toMatchObject({
      sectionId: 'away',
      enemyHealth: null,
      stats: { health: 9 },
    });
    expect(closed.actions(closed.start({ seed: SEED }))).toEqual([attack]);
    expect(() => closed.replay({ seed: SEED }, [flee])).toThrowError(
      expect.objectContaining({ code: 'action-not-allowed' }),
    );
    expect(() => closed.replay({ seed: SEED }, [flee])).toThrowError(EngineError);
  });

  it('waits for a pending section before it can be fought', () => {
    const stats = {
      health: { nameKey: 'n', initial: 10 },
      skill: { nameKey: 'n', initial: 7 },
      money: { nameKey: 'n', initial: 1, triggers: [{ atMost: 0, to: 'away' }] },
    };
    const engine = fight(
      {},
      { onEnter: [{ type: 'changeStat', stat: 'money', by: -1 }] },
      { stats },
    );
    const state = engine.start({ seed: SEED });

    expect(state).toMatchObject({ enemyHealth: null, pendingSectionId: 'away' });
    expect(engine.actions(state)).toEqual([{ type: 'continue' }]);
  });
});
