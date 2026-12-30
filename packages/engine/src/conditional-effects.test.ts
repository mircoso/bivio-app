import { describe, expect, it } from 'vitest';
import { loadSave, serializeSave } from './save';
import { engineFor, pick } from './testing/engine';
import { choice, choices, ending } from './testing/story';

const change = (stat: string, by: number, when?: unknown) => ({
  type: 'changeStat',
  stat,
  by,
  ...(when !== undefined && { when }),
});
const has = (item: string) => ({ type: 'item', item });
const lacks = (item: string) => ({ type: 'not', condition: has(item) });
const keyword = (name: string) => ({ type: 'keyword', keyword: name });

/** One choice with the given effects, leading to a page from which nothing more happens. */
const effectsOfChoice = (effects: unknown[]) =>
  engineFor({
    start: choices([choice('go', 'next', { effects })]),
    next: choices([choice('end', 'won')]),
    won: ending('victory'),
  });

const after = (effects: unknown[]) => {
  const engine = effectsOfChoice(effects);
  return engine.reduce(engine.start({ seed: 1 }), pick('go'));
};

describe('an effect with a condition', () => {
  it('is applied only while its condition holds', () => {
    const state = after([change('money', 1, has('lamp')), change('money', 10, lacks('lamp'))]);

    expect(state.stats.money).toBe(15);
  });

  it('reads the state as it was before the effects of its list', () => {
    // Read one after the other, the second would take the word the first has just given.
    const state = after([
      {
        type: 'addKeyword',
        keyword: 'warned',
        when: { type: 'not', condition: keyword('warned') },
      },
      { type: 'removeKeyword', keyword: 'warned', when: keyword('warned') },
    ]);

    expect(state.keywords).toEqual(['warned']);
  });

  it('is not moved by what an effect before it in the same list changes', () => {
    const state = after([{ type: 'addItem', item: 'lamp' }, change('money', 1, has('lamp'))]);

    expect(state.inventory).toEqual({ lamp: 1 });
    expect(state.stats.money).toBe(5);
  });

  it('is still applied in the declared order with the others that hold', () => {
    const state = after([
      { type: 'setStat', stat: 'money', value: 1 },
      change('money', 2, { type: 'stat', stat: 'money', atLeast: 5 }),
      change('money', -1),
    ]);

    expect(state.stats.money).toBe(2);
  });

  it('works on the way out of a roll and of an answer', () => {
    const engine = engineFor(
      {
        start: {
          type: 'input',
          textKey: 'section.text',
          variable: 'name',
          next: { to: 'door', effects: [change('money', 1, lacks('lamp'))] },
        },
        door: {
          type: 'check',
          textKey: 'section.text',
          check: { rule: 'roll-under', dice: { count: 1, sides: 6 }, stat: 'skill' },
          success: { to: 'won', effects: [change('money', 100, lacks('lamp'))] },
          failure: { to: 'won', effects: [change('money', 100, has('lamp'))] },
        },
        won: ending('victory'),
      },
      { variables: { name: {} } },
    );

    const answered = engine.reduce(engine.start({ seed: 1 }), { type: 'answer', value: 'Ada' });
    const rolled = engine.reduce(answered, { type: 'roll' });

    expect(answered.stats.money).toBe(6);
    expect(rolled.lastRoll).toMatchObject({ success: true });
    expect(rolled.stats.money).toBe(106);
  });

  it('on entry reads the state left by the way taken', () => {
    const engine = engineFor({
      start: choices([choice('go', 'next', { effects: [{ type: 'addItem', item: 'lamp' }] })]),
      next: choices([choice('end', 'won')], { onEnter: [change('money', 1, has('lamp'))] }),
      won: ending('victory'),
    });

    const state = engine.reduce(engine.start({ seed: 1 }), pick('go'));

    expect(state.stats.money).toBe(6);
    expect(loadSave(engine.story, serializeSave(state))).toEqual(state);
  });

  it('refuses a condition that names what the story does not declare', () => {
    expect(() => effectsOfChoice([change('money', 1, has('rope'))])).toThrowError(
      expect.objectContaining({
        issues: [expect.objectContaining({ path: 'sections.start.choices.0.effects.0.when.item' })],
      }),
    );
  });
});
