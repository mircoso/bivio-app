import type { Action, GameState } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { sampleBook } from '../testing/book';
import { describeStep } from './report';

const { engine, story } = sampleBook();

/** Plays the actions and describes the last one. */
function step(seed: number, ...actions: (Action | string)[]) {
  const states = actions.reduce<GameState[]>(
    (all, action) => {
      const next =
        typeof action === 'string' ? { type: 'choose' as const, choice: action } : action;
      return [...all, engine.reduce(all.at(-1) as GameState, next)];
    },
    [engine.start({ seed })],
  );
  const [before, after] = states.slice(-2) as [GameState, GameState];
  return { ...describeStep(story, before, after), before, after };
}

const name = { type: 'answer', value: 'Ada' } as const;
const roll = { type: 'roll' } as const;
const attack = { type: 'attack' } as const;

describe('what changed', () => {
  it('lists items, visible abilities and notes, and nothing hidden', () => {
    expect(step(1, name, 'take').changes).toEqual([
      { kind: 'item', nameKey: 'item.lamp', by: 1 },
      { kind: 'item', nameKey: 'item.coin', by: 3 },
      { kind: 'stat', nameKey: 'stat.health', from: 6, to: 5 },
      { kind: 'note', textKey: 'note.warned', added: true },
    ]);
  });

  it('tells the passing of time', () => {
    expect(step(1, name, 'wait').changes).toEqual([
      { kind: 'time', day: 1, slotKey: 'slot.night' },
    ]);
  });

  it('tells of a secret found', () => {
    expect(step(1, name, 'drop').changes).toContainEqual({
      kind: 'secret',
      titleKey: 'secret.well',
    });
  });

  it('says so when the reader is in the same place and nothing to see changed', () => {
    expect(step(1, name, 'hum').changes).toEqual([{ kind: 'stayed' }]);
  });

  it('has nothing to say on moving to another place with nothing changed', () => {
    expect(step(1, name, 'leave').changes).toEqual([]);
  });
});

describe('a roll', () => {
  it('shows the dice, the modifier, the total and the ability to stay under', () => {
    const { roll: report, after } = step(1, name, 'jump', roll);
    const dice = after.lastRoll?.kind === 'check' ? after.lastRoll.dice : [];

    expect(report).toEqual({
      kind: 'check',
      rule: 'roll-under',
      dice,
      modifier: 1,
      total: (dice[0] ?? 0) + (dice[1] ?? 0) + 1,
      target: 7,
      success: after.sectionId === 'hall',
    });
  });

  it('never gives away a hidden ability through its total or target', () => {
    const { roll: report } = step(1, name, 'guess', roll);

    expect(report).toEqual({
      kind: 'check',
      rule: 'roll-over',
      dice: [expect.any(Number)],
      success: expect.any(Boolean),
    });
  });

  it('gives a combat round with both sides', () => {
    const { roll: report, after } = step(1, name, 'fight', attack);
    const round = after.lastRoll?.kind === 'combat-round' ? after.lastRoll : undefined;

    expect(report).toEqual({
      kind: 'combat',
      heroDice: round?.heroDice,
      heroTotal: round?.heroTotal,
      enemyDice: round?.enemyDice,
      enemyTotal: round?.enemyTotal,
      enemyKey: 'enemy.dog',
      enemyHealth: after.enemyHealth,
      enemyMaxHealth: 4,
      damaged: round?.damaged,
    });
  });

  it('is absent from an action without dice', () => {
    expect(step(1, name, 'wait').roll).toBeNull();
    expect(step(1, name, 'fight', { type: 'flee' }).roll).toBeNull();
  });
});

describe('hidden abilities', () => {
  const hidden = (name: 'skill') => ({
    ...story,
    stats: Object.fromEntries(
      Object.entries(story.stats).map(([stat, definition]) => [
        stat,
        { ...definition, hidden: definition.hidden || stat === name },
      ]),
    ),
  });

  it('keep the target of a roll-under check out of sight', () => {
    const { before, after } = step(1, name, 'jump', roll);

    expect(describeStep(hidden('skill'), before, after).roll).not.toHaveProperty('target');
  });

  it('keep the total of the hero out of sight in a fight', () => {
    const { before, after } = step(1, name, 'fight', attack);

    expect(describeStep(hidden('skill'), before, after).roll).not.toHaveProperty('heroTotal');
  });
});
