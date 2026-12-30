/** Thresholds on the calendar: the rules are on `timeTrigger` in the schema. */
import { describe, expect, it } from 'vitest';
import { loadSave, serializeSave } from './save';
import type { GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, combatRules, d6, ending } from './testing/story';

/** Three slots a day: morning, afternoon, evening. */
const timed = (triggers: unknown[]) => ({ ...calendar, triggers });
const at = (id: string, day: number, to: string, slot?: string) => ({
  id,
  atLeast: { day, ...(slot !== undefined && { slot }) },
  to,
});
const wait = (slots = 1) => ({ effects: [{ type: 'advanceTime', slots }] });

const town = (
  triggers: unknown[],
  sections: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) =>
  engineFor(
    {
      start: choices([
        choice('wait', 'start', wait()),
        choice('long', 'start', wait(7)),
        choice('dawdle', 'bell', wait(1)),
        choice('go', 'bell'),
        choice('end', 'won'),
      ]),
      bell: choices([choice('on', 'start'), choice('stay', 'bell', wait())]),
      horn: choices([choice('on', 'start')]),
      won: ending('victory'),
      lost: ending('defeat'),
      ...sections,
    },
    { calendar: timed(triggers), ...extra },
  );

const where = (state: GameState) => [state.sectionId, state.pendingSectionId];

describe('a threshold on the calendar', () => {
  it('sends the reader away once the day and the slot have come', () => {
    const engine = town([at('dusk', 1, 'bell', 'evening')]);
    const one = engine.reduce(engine.start({ seed: 1 }), pick('wait'));
    expect(where(one)).toEqual(['start', null]);

    const two = engine.reduce(one, pick('wait'));

    expect(where(two)).toEqual(['start', 'bell']);
    expect(engine.actions(two)).toEqual([{ type: 'continue' }]);
    expect(engine.reduce(two, { type: 'continue' }).sectionId).toBe('bell');
  });

  it('starts with the first slot of its day when it names none', () => {
    const engine = town([at('tomorrow', 2, 'horn')]);
    const late = engine.replay({ seed: 1 }, [pick('wait'), pick('wait')]);
    expect(where(late)).toEqual(['start', null]);

    expect(where(engine.reduce(late, pick('wait')))).toEqual(['start', 'horn']);
  });

  it('is served once, however many slots are skipped and however long the time goes on', () => {
    const engine = town([at('dusk', 1, 'horn', 'afternoon')]);

    const pending = engine.reduce(engine.start({ seed: 1 }), pick('long'));
    const back = engine.replay({ seed: 1 }, [
      pick('long'),
      { type: 'continue' },
      pick('on'),
      pick('long'),
    ]);

    expect(where(pending)).toEqual(['start', 'horn']);
    expect(where(back)).toEqual(['start', null]);
    expect(back.servedTriggers).toEqual(['dusk']);
  });

  it('is served once when the moment has passed by a whole day', () => {
    const engine = town([at('noon', 2, 'horn', 'afternoon')]);

    const state = engine.reduce(engine.start({ seed: 1 }), pick('long'));

    expect(where(state)).toEqual(['start', 'horn']);
  });

  it('does not fire inside its own target, where it is spent', () => {
    const engine = town([at('dusk', 1, 'bell', 'evening')]);

    // The reader is in the bell tower when the time comes.
    const inside = engine.replay({ seed: 1 }, [pick('dawdle'), pick('stay')]);
    const out = engine.reduce(inside, pick('on'));

    expect(where(inside)).toEqual(['bell', null]);
    expect(inside.servedTriggers).toEqual(['dusk']);
    expect(where(out)).toEqual(['start', null]);
  });

  it('is spent when the way taken into its target makes the time', () => {
    const engine = town([at('noon', 1, 'bell', 'afternoon')]);

    const inside = engine.reduce(engine.start({ seed: 1 }), pick('dawdle'));

    expect(where(inside)).toEqual(['bell', null]);
    expect(where(engine.reduce(inside, pick('on')))).toEqual(['start', null]);
  });

  it('is not spent by a visit of its target before its time', () => {
    const engine = town([at('dusk', 1, 'bell', 'evening')]);

    const state = engine.replay({ seed: 1 }, [pick('go'), pick('on'), pick('wait'), pick('wait')]);

    expect(where(state)).toEqual(['start', 'bell']);
  });

  it('serves several of them one at a time, each once, and never loops', () => {
    const engine = town([at('first', 1, 'bell', 'afternoon'), at('second', 1, 'horn', 'evening')]);

    const one = engine.reduce(engine.start({ seed: 1 }), pick('long'));
    const two = engine.reduce(one, { type: 'continue' });
    const three = engine.reduce(two, { type: 'continue' });

    expect(where(one)).toEqual(['start', 'bell']);
    expect(where(two)).toEqual(['bell', 'horn']);
    expect(where(three)).toEqual(['horn', null]);
    expect(where(engine.reduce(three, pick('on')))).toEqual(['start', null]);
  });

  it('comes after the thresholds of the stats', () => {
    const engine = town(
      [at('dusk', 1, 'horn', 'afternoon')],
      {
        start: choices([
          choice('collapse', 'start', {
            effects: [{ type: 'setStat', stat: 'health', value: 0 }, { type: 'advanceTime' }],
          }),
        ]),
        rest: choices([choice('wake', 'start')], {
          onEnter: [{ type: 'setStat', stat: 'health', value: 5 }],
        }),
      },
      {
        stats: {
          health: { nameKey: 'stat.health', initial: 5, triggers: [{ atMost: 0, to: 'rest' }] },
        },
      },
    );

    const tired = engine.reduce(engine.start({ seed: 1 }), pick('collapse'));
    const rest = engine.reduce(tired, { type: 'continue' });

    expect(where(tired)).toEqual(['start', 'rest']);
    expect(where(rest)).toEqual(['rest', 'horn']);
  });

  it('is looked at when a game starts', () => {
    const engine = town([at('now', 1, 'bell')]);

    expect(where(engine.start({ seed: 1 }))).toEqual(['start', 'bell']);
  });

  it('takes the reader from an ending they chose, and keeps an ending it leads to', () => {
    const engine = town([at('noon', 1, 'lost', 'afternoon')], {
      start: choices([choice('rush', 'won', wait())]),
    });

    const pending = engine.reduce(engine.start({ seed: 1 }), pick('rush'));
    const end = engine.reduce(pending, { type: 'continue' });

    expect(pending).toMatchObject({ sectionId: 'won', status: 'playing' });
    expect(end).toMatchObject({ sectionId: 'lost', status: 'ended' });
  });

  it('keeps the reader from a fight that begins after its moment', () => {
    const engine = town(
      [at('noon', 1, 'horn', 'afternoon')],
      {
        start: choices([choice('fight', 'rat', wait())]),
        rat: {
          type: 'combat',
          textKey: 'section.text',
          enemy: { nameKey: 'enemy.rat', attack: 0, health: 4 },
          victory: { to: 'won' },
          defeat: { to: 'won' },
        },
      },
      { combat: { ...combatRules, dice: d6(1) } },
    );

    const state = engine.reduce(engine.start({ seed: 1 }), pick('fight'));

    expect(state).toMatchObject({ pendingSectionId: 'horn', enemyHealth: null });
  });

  it('is kept in saves, which serve nothing again', () => {
    const engine = town([at('noon', 1, 'bell', 'afternoon')]);
    const pending = engine.reduce(engine.start({ seed: 1 }), pick('wait'));
    const inside = engine.reduce(pending, { type: 'continue' });

    for (const state of [pending, inside]) {
      expect(loadSave(engine.story, serializeSave(state))).toEqual(state);
    }
    const loaded = loadSave(engine.story, serializeSave(inside));
    expect(where(engine.reduce(loaded, pick('on')))).toEqual(['start', null]);
  });

  it('leaves no mark on the state of a book without one', () => {
    const engine = engineFor({ start: choices([choice('wait', 'start', wait())]) }, { calendar });

    const state = engine.reduce(engine.start({ seed: 1 }), pick('wait'));

    expect(state).not.toHaveProperty('servedTriggers');
  });

  it.each([
    ['an unknown section', at('a', 2, 'attic'), 'calendar.triggers.0.to'],
    ['an unknown slot', at('a', 2, 'bell', 'night'), 'calendar.triggers.0.atLeast.slot'],
  ])('refuses %s', (_label, trigger, path) => {
    expect(() => town([trigger])).toThrowError(
      expect.objectContaining({ issues: [expect.objectContaining({ path })] }),
    );
  });

  it('refuses two thresholds with one name', () => {
    expect(() => town([at('a', 2, 'bell'), at('a', 3, 'horn')])).toThrowError(
      expect.objectContaining({
        issues: [expect.objectContaining({ path: 'calendar.triggers.1.id' })],
      }),
    );
  });
});
