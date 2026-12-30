import { describe, expect, it } from 'vitest';
import { emptyMemory } from './memory';
import { loadSave, serializeSave } from './save';
import type { GameMemory, GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { choice, choices, combatRules, d6, ending } from './testing/story';

const first = { type: 'firstVisit' };
const ever = { type: 'firstVisitEver' };
const not = (condition: unknown) => ({ type: 'not', condition });

/** A square with a lane off it, so that the square can be left and entered again. */
const town = (extra: Record<string, unknown> = {}) =>
  engineFor({
    start: choices([choice('walk', 'square')]),
    square: {
      type: 'choices',
      body: [
        { textKey: 'square.new', when: first },
        { textKey: 'square.again', when: not(first) },
        { textKey: 'square.never', when: ever },
      ],
      onEnter: [{ type: 'changeStat', stat: 'money', by: 1, when: first }],
      choices: [
        choice('greet', 'square', { when: first }),
        choice('lane', 'lane'),
        choice('done', 'won'),
      ],
      ...extra,
    },
    lane: choices([choice('back', 'square')]),
    won: ending('victory'),
  });

const remembering = (visited: string[]): GameMemory => ({
  ...emptyMemory('sample'),
  visited,
  runs: 1,
});

describe('the first visit of a place', () => {
  it('holds on entering it for the first time, and no more on coming back', () => {
    const engine = town();

    const there = engine.reduce(engine.start({ seed: 1 }), pick('walk'));
    expect(engine.text(there)).toEqual(['square.new', 'square.never']);
    expect(engine.choices(there).map((view) => [view.id, view.available])).toEqual([
      ['greet', true],
      ['lane', true],
      ['done', true],
    ]);

    const back = engine.reduce(engine.reduce(there, pick('lane')), pick('back'));
    expect(engine.text(back)).toEqual(['square.again']);
    expect(engine.choices(back)[0]).toMatchObject({ id: 'greet', available: false });
  });

  it('is over for a way that leads back to the page it leaves', () => {
    const engine = town();
    const there = engine.reduce(engine.start({ seed: 1 }), pick('walk'));

    const again = engine.reduce(there, pick('greet'));

    expect(engine.text(again)).toEqual(['square.again']);
  });

  it('applies an effect on entry only once', () => {
    const engine = town();
    const state = engine.replay({ seed: 1 }, [pick('walk'), pick('lane'), pick('back')]);

    expect(state.stats.money).toBe(6);
  });

  it('tells a place new to this game from one no game has been to', () => {
    const engine = town();
    const start = engine.start({ seed: 1, memory: remembering(['square']) });

    const there = engine.reduce(start, pick('walk'));

    expect(engine.text(there)).toEqual(['square.new']);
    expect(there.stats.money).toBe(6);
  });

  it('is kept in saves, which do not apply the entry again', () => {
    const engine = town();
    const there = engine.reduce(engine.start({ seed: 1 }), pick('walk'));

    const loaded = loadSave(engine.story, serializeSave(there));

    expect(loaded).toEqual(there);
    expect(engine.text(loaded)).toEqual(['square.new', 'square.never']);
    expect(loaded.stats.money).toBe(6);
  });

  it('counts a save written before the book asked about it as a return', () => {
    const engine = town();
    const there = engine.reduce(engine.start({ seed: 1 }), pick('walk'));
    const old: GameState = { ...there };
    delete old.arrival;

    const loaded = loadSave(engine.story, serializeSave(old));

    expect(engine.text(loaded)).toEqual(['square.again']);
  });

  it('refuses a save saying a place is new to every game but not to this one', () => {
    const engine = town();
    const there = engine.reduce(engine.start({ seed: 1 }), pick('walk'));
    const wrong = { ...there, arrival: { firstInRun: false, firstEver: true } };

    expect(() => loadSave(engine.story, serializeSave(wrong))).toThrowError(
      expect.objectContaining({ code: 'incompatible-save' }),
    );
  });

  it('stays true through the rounds of a fight', () => {
    const engine = engineFor(
      {
        start: {
          type: 'combat',
          body: [{ textKey: 'fight.new', when: first }],
          enemy: { nameKey: 'enemy.rat', attack: 0, health: 40 },
          victory: { to: 'won' },
          defeat: { to: 'won' },
        },
        won: ending('victory'),
      },
      { combat: { ...combatRules, dice: d6(1), damageToPlayer: 1 } },
    );

    const after = engine.reduce(engine.start({ seed: 1 }), { type: 'attack' });

    expect(engine.text(after)).toEqual(['fight.new']);
  });

  it('refers to the place a redirect arrives in', () => {
    const engine = engineFor(
      {
        start: choices([
          choice('tire', 'start', { effects: [{ type: 'setStat', stat: 'money', value: 0 }] }),
        ]),
        rest: choices([choice('wake', 'won')], {
          body: [{ textKey: 'rest.new', when: first }],
          textKey: undefined,
          onEnter: [{ type: 'setStat', stat: 'money', value: 5 }],
        }),
        won: ending('victory'),
      },
      {
        stats: {
          health: { nameKey: 'stat.health', initial: 10 },
          skill: { nameKey: 'stat.skill', initial: 7 },
          money: { nameKey: 'stat.money', initial: 5, triggers: [{ atMost: 0, to: 'rest' }] },
        },
      },
    );

    const pending = engine.reduce(engine.start({ seed: 1 }), pick('tire'));
    const rest = engine.reduce(pending, { type: 'continue' });

    expect(engine.text(rest)).toEqual(['rest.new']);
  });

  it('is not recorded for a book that never asks, whose saves are as before', () => {
    const engine = engineFor({
      start: choices([choice('walk', 'start'), choice('end', 'won')]),
      won: ending('victory'),
    });

    const state = engine.reduce(engine.start({ seed: 1 }), pick('walk'));

    expect(state).not.toHaveProperty('arrival');
    expect(serializeSave(state)).not.toContain('arrival');
  });

  it('can be told to the reader of a choice that stays in sight', () => {
    const engine = town();
    const back = engine.replay({ seed: 1 }, [pick('walk'), pick('lane'), pick('back')]);

    expect(engine.choices(back)[0]).toMatchObject({ requirement: first });
  });
});
