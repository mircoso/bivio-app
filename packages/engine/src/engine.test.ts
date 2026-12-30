import { describe, expect, it } from 'vitest';
import { EngineError } from './errors';
import { pick, engineFor } from './testing/engine';
import { calendar, choice, choices, ending } from './testing/story';
import { emptyMemory } from './memory';

const done = ending('victory');

function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof EngineError) {
      return error.code;
    }
    throw error;
  }
  throw new Error('Nothing was thrown');
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('starting a game', () => {
  const engine = engineFor({ start: choices([choice('go', 'end')]), end: done });

  it('begins in the start section with the declared statistics and nothing carried', () => {
    expect(engine.start({ seed: 1 })).toEqual({
      storyId: 'sample',
      seed: 1,
      rng: 1,
      status: 'playing',
      sectionId: 'start',
      visited: ['start'],
      passages: [],
      run: 1,
      stats: { health: 10, skill: 7, money: 5 },
      inventory: {},
      keywords: [],
      variables: {},
      calendar: null,
      enemyHealth: null,
      pendingSectionId: null,
      redirects: [],
      lastRoll: null,
      memory: { ...emptyMemory('sample'), visited: ['start'], runs: 1 },
    });
  });

  it('applies the effects of entering the start section', () => {
    const withEntry = engineFor({
      start: choices([choice('go', 'end')], {
        onEnter: [{ type: 'addItem', item: 'lamp' }],
      }),
      end: done,
    });

    expect(withEntry.start({ seed: 1 }).inventory).toEqual({ lamp: 1 });
  });

  it('starts the calendar on the first slot of day one', () => {
    const timed = engineFor({ start: choices([choice('go', 'end')]), end: done }, { calendar });

    expect(timed.start({ seed: 1 }).calendar).toEqual({ day: 1, slot: 0 });
  });

  it('keeps what earlier runs discovered', () => {
    const memory = {
      ...emptyMemory('sample'),
      endings: ['defeat'],
      secrets: ['map'],
      visited: ['end'],
    };

    expect(engine.start({ seed: 1, memory }).memory).toEqual({
      ...memory,
      visited: ['end', 'start'],
      runs: 1,
      untraced: [],
    });
  });

  it('rejects the memory of another story', () => {
    const memory = emptyMemory('other');

    expect(codeOf(() => engine.start({ seed: 1, memory }))).toBe('memory-story-mismatch');
  });

  it.each([1.5, Number.NaN, 2 ** 60])('rejects %s as a seed', (seed) => {
    expect(codeOf(() => engine.start({ seed }))).toBe('invalid-seed');
  });
});

describe('choosing', () => {
  const engine = engineFor({
    start: choices([choice('go', 'hall')]),
    hall: choices([choice('back', 'start'), choice('leave', 'end')]),
    end: done,
  });

  it('moves to the target and records each visited section once', () => {
    const state = engine.replay({ seed: 1 }, [pick('go'), pick('back'), pick('go')]);

    expect(state.sectionId).toBe('hall');
    expect(state.visited).toEqual(['start', 'hall']);
  });

  it('lists the actions the reader can take', () => {
    const state = engine.replay({ seed: 1 }, [pick('go')]);

    expect(engine.actions(state)).toEqual([pick('back'), pick('leave')]);
  });

  it('never changes the state it was given', () => {
    const state = deepFreeze(engine.start({ seed: 1 }));

    const next = engine.reduce(state, pick('go'));

    expect(next).not.toBe(state);
    expect(state.visited).toEqual(['start']);
  });

  it.each([
    ['a choice the section does not have', pick('leave'), 'unknown-choice'],
    ['a roll where there is nothing to roll', { type: 'roll' }, 'action-not-allowed'],
    ['an attack outside combat', { type: 'attack' }, 'action-not-allowed'],
    ['fleeing outside combat', { type: 'flee' }, 'action-not-allowed'],
    ['continuing when nothing is pending', { type: 'continue' }, 'action-not-allowed'],
  ] as const)('rejects %s', (_label, action, code) => {
    expect(codeOf(() => engine.reduce(engine.start({ seed: 1 }), action))).toBe(code);
  });

  it('rejects the state of another story', () => {
    const state = { ...engine.start({ seed: 1 }), storyId: 'other' };

    expect(codeOf(() => engine.reduce(state, pick('go')))).toBe('story-mismatch');
  });
});

describe('locked choices', () => {
  const needsLamp = { type: 'item', item: 'lamp' };
  const engine = engineFor({
    start: choices([
      choice('cellar', 'end', { when: needsLamp, lockedTextKey: 'locked.dark' }),
      choice('passage', 'end', { when: needsLamp, ifLocked: 'hide' }),
      choice('wait', 'start'),
    ]),
    end: done,
  });

  it('are listed with the reason, unless the story hides them', () => {
    expect(engine.choices(engine.start({ seed: 1 }))).toEqual([
      {
        id: 'cellar',
        textKey: 'choice.cellar',
        available: false,
        lockedTextKey: 'locked.dark',
        requirement: { type: 'item', item: 'lamp', atLeast: 1 },
      },
      { id: 'wait', textKey: 'choice.wait', available: true },
    ]);
  });

  it('cannot be taken, hidden or not', () => {
    const state = engine.start({ seed: 1 });

    expect(codeOf(() => engine.reduce(state, pick('cellar')))).toBe('choice-locked');
    expect(codeOf(() => engine.reduce(state, pick('passage')))).toBe('choice-locked');
    expect(engine.actions(state)).toEqual([pick('wait')]);
  });
});

describe('conditions', () => {
  // `prepare` applies the effects under test, then the hub offers the guarded choice.
  const available = (when: unknown, effects: unknown[], memory?: object) => {
    const engine = engineFor(
      {
        start: choices([choice('prepare', 'hub', { effects })]),
        hub: choices([choice('guarded', 'end', { when }), choice('wait', 'hub')]),
        cellar: done,
        end: done,
      },
      { calendar },
    );
    const state = engine.replay(
      {
        seed: 1,
        ...(memory ? { memory: { ...emptyMemory('sample'), ...memory } } : {}),
      },
      [pick('prepare')],
    );
    return engine.choices(state)[0]?.available;
  };

  const stat = (bounds: object) => ({ type: 'stat', stat: 'money', ...bounds });
  const addKeyword = { type: 'addKeyword', keyword: 'warned' };
  const keyword = { type: 'keyword', keyword: 'warned' };
  const lamp = { type: 'item', item: 'lamp' };

  it.each([
    ['stat at least', stat({ atLeast: 5 }), true],
    ['stat above the value', stat({ atLeast: 6 }), false],
    ['stat at most', stat({ atMost: 5 }), true],
    ['stat below the value', stat({ atMost: 4 }), false],
    ['stat within both bounds', stat({ atLeast: 4, atMost: 6 }), true],
    ['item not carried', lamp, false],
    ['keyword not learned', keyword, false],
    ['visited section', { type: 'visited', section: 'start' }, true],
    ['section never visited', { type: 'visited', section: 'cellar' }, false],
    ['ending never reached', { type: 'endingReached', ending: 'victory' }, false],
    ['day in range', { type: 'day', atLeast: 1, atMost: 1 }, true],
    ['day not yet come', { type: 'day', atLeast: 2 }, false],
    ['current time slot', { type: 'timeSlot', slot: 'morning' }, true],
    ['another time slot', { type: 'timeSlot', slot: 'evening' }, false],
    ['negation', { type: 'not', condition: keyword }, true],
    ['any of two', { type: 'any', of: [keyword, stat({ atLeast: 1 })] }, true],
    ['all of two with one false', { type: 'all', of: [keyword, stat({ atLeast: 1 })] }, false],
  ])('%s', (_label, when, expected) => {
    expect(available(when, [])).toBe(expected);
  });

  it.each([
    ['item carried', lamp, [{ type: 'addItem', item: 'lamp' }], true],
    ['too few items', { ...lamp, atLeast: 2 }, [{ type: 'addItem', item: 'lamp' }], false],
    ['keyword learned', keyword, [addKeyword], true],
    [
      'secret discovered',
      { type: 'secretDiscovered', secret: 'map' },
      [{ type: 'discoverSecret', secret: 'map' }],
      true,
    ],
    ['later day', { type: 'day', atLeast: 2 }, [{ type: 'advanceTime', slots: 3 }], true],
    [
      'later time slot',
      { type: 'timeSlot', slot: 'evening' },
      [{ type: 'advanceTime', slots: 2 }],
      true,
    ],
  ])('%s after the effects', (_label, when, effects, expected) => {
    expect(available(when, effects)).toBe(expected);
  });

  it.each([
    [
      'an ending of an earlier run',
      { type: 'endingReached', ending: 'defeat' },
      { endings: ['defeat'] },
    ],
    ['enough endings', { type: 'endingsReached', atLeast: 2 }, { endings: ['defeat', 'victory'] }],
    [
      'a secret of an earlier run',
      { type: 'secretDiscovered', secret: 'map' },
      { secrets: ['map'] },
    ],
  ])('reads %s from the memory', (_label, when, memory) => {
    expect(available(when, [], memory)).toBe(true);
    expect(available(when, [])).toBe(false);
  });

  it('does not count endings the story no longer has', () => {
    const when = { type: 'endingsReached', atLeast: 2 };

    expect(available(when, [], { endings: ['defeat', 'removed'] })).toBe(false);
  });
});

describe('effects', () => {
  const after = (effects: unknown[], overrides: Record<string, unknown> = {}) => {
    const engine = engineFor(
      {
        start: choices([choice('go', 'hub', { effects })]),
        hub: choices([choice('on', 'end')]),
        end: done,
      },
      overrides,
    );
    return engine.replay({ seed: 1 }, [pick('go')]);
  };
  const change = (stat: string, by: number) => ({ type: 'changeStat', stat, by });

  it('changes and sets statistics within their bounds', () => {
    expect(after([change('health', 5), change('money', 100)]).stats).toEqual({
      health: 10,
      skill: 7,
      money: 105,
    });
    expect(
      after([change('money', -100), { type: 'setStat', stat: 'health', value: 4 }]).stats,
    ).toEqual({ health: 4, skill: 7, money: 0 });
    expect(after([{ type: 'setStat', stat: 'health', value: 99 }]).stats.health).toBe(10);
  });

  it('counts carried items and forgets those used up', () => {
    const add = (quantity: number) => ({ type: 'addItem', item: 'potion', quantity });
    const remove = (quantity: number) => ({ type: 'removeItem', item: 'potion', quantity });

    expect(after([add(2), add(1), remove(1)]).inventory).toEqual({ potion: 2 });
    expect(after([add(1), remove(5)]).inventory).toEqual({});
    expect(after([remove(1)]).inventory).toEqual({});
  });

  it('treats a name that objects also use like any other', () => {
    const items = { constructor: { nameKey: 'item.plan' } };
    const effects = [{ type: 'addItem', item: 'constructor', quantity: 2 }];
    const carried = { type: 'item', item: 'constructor' };
    const engine = engineFor(
      {
        start: choices([
          choice('early', 'end', { when: carried }),
          choice('go', 'hub', { effects }),
        ]),
        hub: choices([choice('late', 'end', { when: { ...carried, atLeast: 2 } })]),
        end: done,
      },
      { items },
    );
    const state = engine.start({ seed: 1 });

    expect(engine.choices(state)[0]?.available).toBe(false);
    const next = engine.reduce(state, pick('go'));
    expect(next.inventory).toEqual({ constructor: 2 });
    expect(engine.choices(next)[0]?.available).toBe(true);
  });

  it('learns and forgets keywords', () => {
    const add = { type: 'addKeyword', keyword: 'warned' };

    expect(after([add, add]).keywords).toEqual(['warned']);
    expect(after([add, { type: 'removeKeyword', keyword: 'warned' }]).keywords).toEqual([]);
  });

  it('records a discovered secret once', () => {
    const discover = { type: 'discoverSecret', secret: 'map' };

    expect(after([discover, discover]).memory.secrets).toEqual(['map']);
  });

  it('spends time slots and rolls over to the following days', () => {
    expect(after([{ type: 'advanceTime' }], { calendar }).calendar).toEqual({ day: 1, slot: 1 });
    expect(after([{ type: 'advanceTime', slots: 7 }], { calendar }).calendar).toEqual({
      day: 3,
      slot: 1,
    });
  });
});

describe('a depleted statistic', () => {
  const stats = {
    health: { nameKey: 'n', initial: 3, triggers: [{ atMost: 0, to: 'collapse' }] },
  };
  const hurt = { type: 'changeStat', stat: 'health', by: -3 };
  const engine = engineFor(
    {
      start: choices([
        choice('jump', 'pit', { effects: [hurt] }),
        choice('trap', 'spikes'),
        choice('exit', 'end', { effects: [hurt] }),
        choice('straight', 'collapse', { effects: [hurt] }),
      ]),
      pit: choices([choice('climb', 'end')]),
      spikes: choices([choice('climb', 'end')], { onEnter: [hurt] }),
      collapse: choices([choice('rise', 'pit', { effects: [hurt] })]),
      end: done,
    },
    { stats },
  );
  const run = (...taken: string[]) => engine.replay({ seed: 1 }, taken.map(pick));

  it.each([
    ['a choice', 'jump', 'pit'],
    ['entering a section', 'trap', 'spikes'],
  ])('after %s lets the reader see the section, then only continue', (_label, taken, shown) => {
    const state = run(taken);

    expect(state).toMatchObject({ sectionId: shown, pendingSectionId: 'collapse' });
    expect(engine.actions(state)).toEqual([{ type: 'continue' }]);
    expect(engine.choices(state)).toEqual([]);
    expect(codeOf(() => engine.reduce(state, pick('climb')))).toBe('action-not-allowed');

    const next = engine.reduce(state, { type: 'continue' });
    expect(next).toMatchObject({ sectionId: 'collapse', pendingSectionId: null });
  });

  it('takes precedence over an ending', () => {
    const state = run('exit');

    expect(state).toMatchObject({
      sectionId: 'end',
      status: 'playing',
      pendingSectionId: 'collapse',
      memory: { endings: [] },
    });
  });

  it('does not interrupt when the reader is already heading there', () => {
    expect(run('straight')).toMatchObject({ sectionId: 'collapse', pendingSectionId: null });
  });

  it('interrupts again while the statistic stays at its minimum', () => {
    const state = engine.replay({ seed: 1 }, [pick('jump'), { type: 'continue' }, pick('rise')]);

    expect(state).toMatchObject({ sectionId: 'pit', pendingSectionId: 'collapse' });
  });
});

describe('endings', () => {
  const engine = engineFor({ start: choices([choice('go', 'end')]), end: done });
  const state = () => engine.replay({ seed: 1 }, [pick('go')]);

  it('end the game and are remembered', () => {
    expect(state()).toMatchObject({
      status: 'ended',
      sectionId: 'end',
      memory: { endings: ['victory'] },
    });
    expect(engine.actions(state())).toEqual([]);
  });

  it('accept no further action', () => {
    expect(codeOf(() => engine.reduce(state(), pick('go')))).toBe('game-over');
  });

  it('are remembered once across runs and open what was hidden', () => {
    const secretive = engineFor({
      start: choices([
        choice('go', 'end'),
        choice('again', 'end', { when: { type: 'endingsReached', atLeast: 1 }, ifLocked: 'hide' }),
      ]),
      end: done,
    });
    const first = secretive.replay({ seed: 1 }, [pick('go')]);
    const second = secretive.start({ seed: 2, memory: first.memory });

    expect(secretive.choices(secretive.start({ seed: 2 }))).toHaveLength(1);
    expect(secretive.choices(second)).toHaveLength(2);
    expect(secretive.reduce(second, pick('again')).memory.endings).toEqual(['victory']);
  });
});
