import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import { emptyMemory } from './memory';
import { parseStory } from './parse';
import { loadSave, serializeSave } from './save';
import { engineFor, pick } from './testing/engine';
import { choice, choices, combatRules, ending, rawStory } from './testing/story';
import { fillPlaceholders } from './text';

const done = ending('victory');

const issuePaths = (data: unknown) => {
  try {
    parseStory(data);
  } catch (error) {
    if (error instanceof StoryFormatError) {
      return error.issues.map((issue) => issue.path);
    }
    throw error;
  }
  return [];
};

describe('hidden stats', () => {
  const stats = {
    suspicion: { nameKey: 'stat.suspicion', initial: 3, hidden: true },
    money: { nameKey: 'stat.money', initial: 5 },
  };

  it('are flagged for the interface and otherwise work like any other', () => {
    const engine = engineFor(
      {
        start: choices([
          choice('go', 'end', { when: { type: 'stat', stat: 'suspicion', atLeast: 3 } }),
        ]),
        end: done,
      },
      { stats },
    );

    expect(engine.story.stats.suspicion?.hidden).toBe(true);
    expect(engine.story.stats.money?.hidden).toBe(false);
    expect(engine.replay({ seed: 1 }, [pick('go')]).status).toBe('ended');
  });
});

describe('text chosen by the reader', () => {
  const variables = { player_name: { maxLength: 8 } };
  const sections = {
    start: { type: 'input', textKey: 't', variable: 'player_name', next: { to: 'hall' } },
    hall: choices([choice('on', 'end')]),
    end: done,
  };
  const engine = engineFor(sections, { variables });
  const answer = (value: string) => ({ type: 'answer', value }) as const;

  it('is asked for by the section, and is the only thing to do there', () => {
    const state = engine.start({ seed: 1 });

    expect(state.variables).toEqual({});
    expect(engine.actions(state)).toEqual([
      { type: 'answer', variable: 'player_name', maxLength: 8 },
    ]);
  });

  it('is kept, without surrounding spaces, for the rest of the game and in saves', () => {
    const state = engine.replay({ seed: 1 }, [answer('  Ada  '), pick('on')]);

    expect(state.variables).toEqual({ player_name: 'Ada' });
    expect(loadSave(engine.story, serializeSave(state)).variables).toEqual({ player_name: 'Ada' });
  });

  it.each([
    ['empty', '   '],
    ['too long', 'Alexandra'],
    ['with a line break', 'A\nB'],
    ['with a line separator', 'A\u2028B'],
  ])('is refused when %s', (_label, value) => {
    expect(() => engine.replay({ seed: 1 }, [answer(value)])).toThrowError(
      expect.objectContaining({ name: 'EngineError', code: 'invalid-answer' }),
    );
  });

  it('counts characters, not code units', () => {
    const value = '\u{1F409}'.repeat(8);

    expect(engine.replay({ seed: 1 }, [answer(value)]).variables.player_name).toBe(value);
  });

  it('cannot be given where nothing is asked', () => {
    expect(() => engine.replay({ seed: 1 }, [answer('Ada'), answer('Eva')])).toThrowError(
      expect.objectContaining({ code: 'action-not-allowed' }),
    );
  });

  it('applies the effects of the answer', () => {
    const withEffect = engineFor(
      {
        ...sections,
        start: {
          ...sections.start,
          next: { to: 'hall', effects: [{ type: 'addKeyword', keyword: 'warned' }] },
        },
      },
      { variables },
    );

    expect(withEffect.replay({ seed: 1 }, [answer('Ada')]).keywords).toEqual(['warned']);
  });

  it.each([
    ['not declared', { nickname: 'Ada' }],
    ['longer than allowed', { player_name: 'Alexandra' }],
  ])('makes a save incompatible when it is %s', (_label, values) => {
    const state = { ...engine.replay({ seed: 1 }, [answer('Ada')]), variables: values };

    expect(() => loadSave(engine.story, serializeSave(state))).toThrowError(
      expect.objectContaining({ code: 'incompatible-save' }),
    );
  });

  it('must be declared by the story', () => {
    expect(issuePaths(rawStory(sections))).toEqual(['sections.start.variable']);
  });

  it('replaces the placeholders that name a variable, once, and leaves other braces', () => {
    const values = { player_name: '{title}', title: 'Dr' };

    expect(fillPlaceholders('{title} {player_name}, {unknown} {constructor}', values)).toBe(
      'Dr {title}, {unknown} {constructor}',
    );
  });
});

describe('a section body made of fragments', () => {
  const body = [
    { textKey: 'hall.base' },
    { textKey: 'hall.lamp', when: { type: 'item', item: 'lamp' } },
    { textKey: 'hall.again', when: { type: 'endingsReached', atLeast: 1 } },
  ];
  const engine = engineFor({
    start: choices([choice('take', 'hall', { effects: [{ type: 'addItem', item: 'lamp' }] })]),
    hall: { type: 'choices', body, choices: [choice('on', 'end')] },
    end: done,
  });

  it('shows, in order, the fragments whose condition holds', () => {
    const memory = { ...emptyMemory('sample'), endings: ['defeat'] };

    expect(engine.text(engine.replay({ seed: 1 }, [pick('take')]))).toEqual([
      'hall.base',
      'hall.lamp',
    ]);
    expect(engine.text(engine.replay({ seed: 1, memory }, [pick('take')]))).toEqual([
      'hall.base',
      'hall.lamp',
      'hall.again',
    ]);
  });

  it('is a single fragment for a section with one text key', () => {
    expect(engine.text(engine.start({ seed: 1 }))).toEqual(['section.text']);
  });

  it.each([
    ['both a text key and a body', { textKey: 't', body }],
    ['neither a text key nor a body', {}],
  ])('rejects a section with %s', (_label, text) => {
    const sections = {
      start: { type: 'choices', ...text, choices: [choice('on', 'end')] },
      end: done,
    };

    expect(issuePaths(rawStory(sections))).toEqual(['sections.start']);
  });

  it('checks the names used by fragment conditions', () => {
    const sections = {
      start: {
        type: 'ending',
        ending: 'victory',
        body: [{ textKey: 't', when: { type: 'item', item: 'rope' } }],
      },
    };

    expect(issuePaths(rawStory(sections))).toEqual(['sections.start.body.0.when.item']);
  });
});

describe('moods', () => {
  const sections = (mood: string) => ({
    start: choices([choice('go', 'end')], { mood }),
    end: done,
  });

  it('are declared by the story and carried by the sections', () => {
    const story = parseStory(rawStory(sections('calm'), { moods: ['calm', 'dread'] }));

    expect(story.sections.start?.mood).toBe('calm');
  });

  it('rejects an undeclared or repeated mood', () => {
    expect(issuePaths(rawStory(sections('dread'), { moods: ['calm'] }))).toEqual([
      'sections.start.mood',
    ]);
    expect(issuePaths(rawStory(sections('calm'), { moods: ['calm', 'calm'] }))).toEqual([
      'moods.1',
    ]);
  });
});

describe('stat thresholds', () => {
  const stats = {
    health: { nameKey: 'n', initial: 10 },
    skill: { nameKey: 'n', initial: 7 },
    alarm: {
      nameKey: 'n',
      initial: 0,
      triggers: [
        { atLeast: 10, to: 'caught' },
        { atLeast: 5, to: 'warned' },
      ],
    },
  };
  const raise = (by: number) => ({ type: 'changeStat', stat: 'alarm', by });
  const engine = engineFor(
    {
      start: choices([
        choice('sneak', 'start', { effects: [raise(3)] }),
        choice('run', 'start', { effects: [raise(12)] }),
      ]),
      warned: choices([choice('back', 'start')]),
      caught: done,
    },
    { stats },
  );
  const run = (...taken: string[]) => engine.replay({ seed: 1 }, taken.map(pick));

  it('redirect when a stat rises into them', () => {
    expect(run('sneak').pendingSectionId).toBeNull();
    expect(run('sneak', 'sneak').pendingSectionId).toBe('warned');
  });

  it('are tried in the declared order', () => {
    expect(run('run').pendingSectionId).toBe('caught');
  });

  it('interrupt a combat that goes on', () => {
    const wounded = {
      ...stats,
      health: { nameKey: 'n', initial: 10, triggers: [{ atMost: 8, to: 'flight' }] },
    };
    const fighting = engineFor(
      {
        start: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 'n', attack: 7, health: 8 },
          victory: { to: 'caught' },
          defeat: { to: 'caught' },
        },
        warned: done,
        flight: done,
        caught: done,
      },
      { stats: wounded, combat: combatRules },
    );

    // With seed 42 the first round goes to the enemy.
    const state = fighting.replay({ seed: 42 }, [{ type: 'attack' }]);

    expect(state).toMatchObject({
      pendingSectionId: 'flight',
      enemyHealth: null,
      stats: { health: 8 },
    });
    expect(fighting.actions(state)).toEqual([{ type: 'continue' }]);
  });

  it.each([
    ['without bounds', { to: 'caught' }],
    ['to an unknown section', { atLeast: 1, to: 'nowhere' }],
  ])('rejects a threshold %s', (_label, trigger) => {
    const broken = { alarm: { nameKey: 'n', initial: 0, triggers: [trigger] } };

    expect(() =>
      parseStory(rawStory({ caught: done }, { start: 'caught', stats: broken })),
    ).toThrow(StoryFormatError);
  });
});
