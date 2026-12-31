/** Chapters: what crosses into one, and what a story with them must respect. */
import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { StoryFormatError } from './errors';
import { parseStory } from './parse';
import { loadSave, serializeSave } from './save';
import type { GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, combatRules, d6, ending, rawStory } from './testing/story';

type Json = Record<string, unknown>;

const chapter = (id: string, start: string, carries?: Json): Json => ({
  id,
  titleKey: `chapter.${id}`,
  start,
  ...(carries && { carries }),
});

/** Puts the sections of each list in the chapter of that name. */
const placed = (lists: Record<string, Record<string, Json>>) =>
  Object.fromEntries(
    Object.entries(lists).flatMap(([id, sections]) =>
      Object.entries(sections).map(([name, section]) => [name, { ...section, chapter: id }]),
    ),
  );

/** Two chapters: everything there is to carry is gained in the first. */
const load = [
  { type: 'changeStat', stat: 'health', by: -4 },
  { type: 'changeStat', stat: 'money', by: 6 },
  { type: 'addItem', item: 'lamp' },
  { type: 'addItem', item: 'potion', quantity: 5 },
  { type: 'addKeyword', keyword: 'warned' },
  { type: 'addKeyword', keyword: 'owed' },
  { type: 'advanceTime', slots: 4 },
];
const crossing = (carries?: Json, sections: Record<string, Json> = {}, extra: Json = {}) =>
  engineFor(
    placed({
      one: {
        start: { type: 'input', textKey: 't', variable: 'name', next: { to: 'yard' } },
        yard: choices([choice('load', 'yard', { effects: load }), choice('go', 'dawn')]),
        shed: choices([choice('go', 'dawn')]),
      },
      two: {
        dawn: choices([choice('on', 'field'), choice('end', 'won')]),
        field: choices([choice('back', 'dawn')]),
        won: ending('victory'),
        ...sections,
      },
    }),
    {
      keywords: ['warned', 'owed'],
      variables: { name: {}, town: {} },
      calendar,
      chapters: [chapter('one', 'start'), chapter('two', 'dawn', carries)],
      ...extra,
    },
  );
const across = (engine: ReturnType<typeof crossing>) =>
  engine.replay({ seed: 1 }, [{ type: 'answer', value: 'Ada' }, pick('load'), pick('go')]);

const issuesOf = (sections: Record<string, unknown>, overrides: Json) => {
  try {
    parseStory(rawStory(sections, overrides));
    return [];
  } catch (error) {
    return (error as StoryFormatError).issues.map(({ path }) => path);
  }
};

describe('crossing into a chapter', () => {
  it('puts everything that is not carried back to where it began', () => {
    const state = across(crossing());

    expect(state.sectionId).toBe('dawn');
    // One by one: an empty object matches any, when it is a part of what is expected.
    expect(state.stats).toEqual({ health: 10, skill: 7, money: 5 });
    expect(state.inventory).toEqual({});
    expect(state.keywords).toEqual([]);
    expect(state.variables).toEqual({});
    expect(state.calendar).toEqual({ day: 1, slot: 0 });
  });

  it('keeps what is carried as it is', () => {
    const state = across(
      crossing({
        stats: ['health'],
        items: ['potion'],
        keywords: ['owed'],
        variables: ['name'],
        calendar: true,
      }),
    );

    expect(state.stats).toEqual({ health: 6, skill: 7, money: 5 });
    expect(state.inventory).toEqual({ potion: 5 });
    expect(state.keywords).toEqual(['owed']);
    expect(state.variables).toEqual({ name: 'Ada' });
    expect(state.calendar).toEqual({ day: 2, slot: 1 });
  });

  it('lowers a stat or an item to the highest of its steps, or to nothing below them all', () => {
    const carrying = (health: number[], potion: number[]) =>
      across(
        crossing({
          stats: [{ stat: 'health', steps: health }],
          items: [{ item: 'potion', steps: potion }],
        }),
      );

    expect(carrying([1], [1])).toMatchObject({ stats: { health: 1 }, inventory: { potion: 1 } });
    expect(carrying([9, 5, 2], [5, 2])).toMatchObject({
      stats: { health: 5 },
      inventory: { potion: 5 },
    });
    const none = carrying([7], [6]);
    expect(none.stats.health).toBe(0);
    expect(none.inventory).toEqual({});
  });

  it('comes after the effects of the way, and before those of the section', () => {
    const engine = engineFor(
      placed({
        one: {
          start: choices([
            choice('go', 'dawn', { effects: [{ type: 'changeStat', stat: 'money', by: 2 }] }),
          ]),
        },
        two: {
          dawn: choices([choice('end', 'won')], {
            onEnter: [
              { type: 'changeStat', stat: 'money', by: 100 },
              {
                type: 'addKeyword',
                keyword: 'warned',
                when: { type: 'stat', stat: 'money', atLeast: 7 },
              },
            ],
          }),
          won: ending('victory'),
        },
      }),
      { chapters: [chapter('one', 'start'), chapter('two', 'dawn', { stats: ['money'] })] },
    );

    const state = engine.replay({ seed: 1 }, [pick('go')]);

    expect(state).toMatchObject({ stats: { money: 107 }, keywords: ['warned'] });
  });

  it('happens once: going back to the start of the same chapter changes nothing', () => {
    const engine = crossing(
      {},
      {
        field: choices([
          choice('back', 'dawn', { effects: [{ type: 'addKeyword', keyword: 'warned' }] }),
        ]),
      },
    );

    const state = [pick('on'), pick('back')].reduce(engine.reduce, across(engine));

    expect(state).toMatchObject({ sectionId: 'dawn', keywords: ['warned'] });
  });

  it('leaves the road, the dice and what lasts across games alone', () => {
    const engine = crossing();
    const before = engine.replay({ seed: 1 }, [{ type: 'answer', value: 'Ada' }, pick('load')]);
    const state = engine.reduce(before, pick('go'));

    expect(state.visited).toEqual(['start', 'yard', 'dawn']);
    expect(state.passages).toContainEqual(['yard', 'go', 'dawn']);
    expect(state.memory.visited).toEqual(['start', 'yard', 'dawn']);
    expect([state.rng, state.seed, state.run]).toEqual([before.rng, before.seed, before.run]);
  });

  it('goes on with the dice where they were', () => {
    const check = { rule: 'roll-over', dice: d6(1), difficulty: 1 };
    const engine = engineFor(
      placed({
        one: {
          start: {
            type: 'check',
            textKey: 't',
            check,
            success: { to: 'yard' },
            failure: { to: 'yard' },
          },
          yard: choices([choice('go', 'dawn')]),
        },
        two: { dawn: ending('victory') },
      }),
      { chapters: [chapter('one', 'start'), chapter('two', 'dawn')] },
    );
    const rolled = engine.replay({ seed: 1 }, [{ type: 'roll' }]);
    expect(rolled.rng).not.toBe(engine.start({ seed: 1 }).rng);

    const there = engine.reduce(rolled, pick('go'));

    expect([there.sectionId, there.rng]).toEqual(['dawn', rolled.rng]);
  });

  it('answers for the places of the chapter the reader is in only', () => {
    const seen = (section: string) => ({
      textKey: `seen.${section}`,
      when: { type: 'visited', section },
    });
    const engine = crossing(
      {},
      {
        field: choices([choice('back', 'dawn')], {
          textKey: undefined,
          body: [seen('yard'), seen('dawn')],
        }),
      },
    );

    expect(engine.text(engine.reduce(across(engine), pick('on')))).toEqual(['seen.dawn']);
  });

  it('answers for a place of a chapter before when the visit to it is carried', () => {
    const asked = (section: string) => ({
      dawn: choices([choice('ask', 'won', { when: { type: 'visited', section } })]),
    });
    const open = (section: string, visited: string[]) => {
      const engine = crossing({ visited }, asked(section));
      return engine.actions(across(engine)).length;
    };

    expect(open('yard', ['yard'])).toBe(1);
    expect(open('yard', ['start'])).toBe(0);
    // Carried, but the reader has never been there.
    const engine = crossing({ visited: ['shed'] }, asked('shed'), {});
    expect(engine.story.chapters[1]?.carries.visited).toEqual(['shed']);
    expect(engine.actions(across(engine))).toEqual([]);
  });

  it('can be loaded and goes on as if it had not been saved', () => {
    const engine = crossing({ stats: [{ stat: 'health', steps: [1] }], variables: ['name'] });
    const state = across(engine);

    const loaded = loadSave(engine.story, serializeSave(state));

    expect(loaded).toEqual(state);
    expect(serializeSave(loaded)).toBe(serializeSave(state));
    expect(engine.reduce(loaded, pick('on'))).toEqual(engine.reduce(state, pick('on')));
  });
});

describe('the thresholds of a story with chapters', () => {
  const lose = { effects: [{ type: 'changeStat', stat: 'health', by: -10 }] };
  const later = { effects: [{ type: 'advanceTime', slots: 3 }] };
  const three = (extra: Json, carries: Json = {}) =>
    engineFor(
      placed({
        one: {
          start: choices([
            choice('hurt', 'start', lose),
            choice('wait', 'start', later),
            choice('go', 'dawn'),
            choice('fall', 'dawn', lose),
          ]),
          grave: ending('defeat'),
        },
        two: {
          dawn: choices([
            choice('look', 'bell'),
            choice('hurt', 'dawn', lose),
            choice('wait', 'dawn', later),
            choice('go', 'dusk'),
          ]),
          bell: choices([choice('back', 'dawn')]),
          pit: ending('defeat'),
        },
        three: {
          dusk: choices([
            choice('hurt', 'dusk', lose),
            choice('wait', 'dusk', later),
            choice('end', 'won'),
          ]),
          won: ending('victory'),
        },
      }),
      {
        calendar,
        chapters: [
          chapter('one', 'start'),
          chapter('two', 'dawn', carries),
          chapter('three', 'dusk', carries),
        ],
        ...extra,
      },
    );
  const health = (targets: string[]) => ({
    stats: {
      health: {
        nameKey: 'h',
        initial: 10,
        max: 10,
        triggers: targets.map((to) => ({ atMost: 0, to })),
      },
    },
  });
  const clock = (id: string, day: number, to: string) => ({
    calendar: { ...calendar, triggers: [{ id, atLeast: { day }, to }] },
  });
  const go = (engine: ReturnType<typeof three>, ...ids: string[]): GameState =>
    engine.replay({ seed: 1 }, ids.map(pick));

  it('work inside the chapter of their target', () => {
    const engine = three(health(['grave', 'pit']));

    expect(go(engine, 'hurt').pendingSectionId).toBe('grave');
    expect(go(engine, 'go', 'hurt').pendingSectionId).toBe('pit');
    expect(go(engine, 'go', 'go', 'hurt').pendingSectionId).toBeNull();
  });

  it('are those of the chapter arrived in, once what is carried has crossed', () => {
    expect(go(three(health(['grave', 'pit'])), 'fall').pendingSectionId).toBeNull();
    const carried = three(health(['grave', 'pit']), { stats: ['health'] });
    expect(go(carried, 'fall').pendingSectionId).toBe('pit');
  });

  it('open a chapter from any of those before it, and never bring back to its start', () => {
    const engine = three(clock('third', 2, 'dusk'), { calendar: true });

    const late = go(engine, 'wait');
    expect(late.pendingSectionId).toBe('dusk');
    expect(go(engine, 'go', 'wait').pendingSectionId).toBe('dusk');

    const there = engine.reduce(late, { type: 'continue' });
    expect(there).toMatchObject({ sectionId: 'dusk', pendingSectionId: null, redirects: [] });
    expect(engine.reduce(there, pick('wait')).pendingSectionId).toBeNull();
  });

  it('have no more effect in the chapter they open, though they still hold', () => {
    const engine = three(health(['dawn']), { stats: ['health'] });

    const there = engine.reduce(go(engine, 'hurt'), { type: 'continue' });
    expect(there).toMatchObject({ sectionId: 'dawn', stats: { health: 0 } });

    expect(engine.reduce(there, pick('look'))).toMatchObject({
      sectionId: 'bell',
      pendingSectionId: null,
    });
  });

  it('on the calendar are forgotten with the chapter they belong to', () => {
    const engine = three(clock('noon', 2, 'bell'));
    const rung = engine.reduce(go(engine, 'go', 'wait'), { type: 'continue' });
    expect(rung).toMatchObject({ sectionId: 'bell', servedTriggers: ['noon'] });

    const next = [pick('back'), pick('go')].reduce(engine.reduce, rung);

    expect(next.sectionId).toBe('dusk');
    expect(next).not.toHaveProperty('servedTriggers');
    expect(loadSave(engine.story, serializeSave(next))).toEqual(next);
  });
});

describe('the format of chapters', () => {
  const two = (over: Json = {}, sections: Record<string, Json> = {}) =>
    issuesOf(
      {
        ...placed({
          one: { start: choices([choice('go', 'dawn')]) },
          two: { dawn: choices([choice('end', 'won')]), won: ending('victory') },
        }),
        ...sections,
      },
      { chapters: [chapter('one', 'start'), chapter('two', 'dawn')], ...over },
    );
  const inTwo = (carries: Json) => ({
    chapters: [chapter('one', 'start'), chapter('two', 'dawn', carries)],
  });

  it('accepts a book in chapters, and one that names none', () => {
    expect(two()).toEqual([]);
    expect(parseStory(rawStory({ start: ending('victory') })).chapters).toEqual([]);
  });

  it('wants a chapter for every section', () => {
    expect(two({}, { won: ending('victory') })).toEqual(['sections.won']);
    expect(two({}, { won: ending('victory', { chapter: 'nine' }) })).toEqual([
      'sections.won.chapter',
    ]);
    expect(two({ chapters: [] })).toEqual([
      'sections.start.chapter',
      'sections.dawn.chapter',
      'sections.won.chapter',
    ]);
  });

  it('starts each chapter in one of its own sections, the first where the book starts', () => {
    const chapters = (one: string, second: string) => ({
      chapters: [chapter('one', one), chapter('two', second)],
    });
    expect(two(chapters('start', 'start'))).toContain('chapters.1.start');
    expect(two(chapters('start', 'nowhere'))).toContain('chapters.1.start');
    expect(two({ start: 'dawn' })).toContain('chapters.0.start');
  });

  it('refuses a way back, and a way in that is not through the start', () => {
    const aside = choices([choice('go', 'dawn'), choice('skip', 'won')], { chapter: 'one' });
    expect(two({}, { start: aside })).toEqual(['sections.start.choices.1.to']);
    const back = choices([choice('end', 'won'), choice('back', 'start')], { chapter: 'two' });
    expect(two({}, { dawn: back })).toEqual(['sections.dawn.choices.1.to']);
  });

  it('refuses a way into the middle of a chapter also when it skips one', () => {
    const skipping = (to: string) =>
      issuesOf(
        placed({
          one: { start: choices([choice('go', 'dawn'), choice('skip', to)]) },
          two: { dawn: choices([choice('go', 'dusk')]) },
          three: { dusk: choices([choice('end', 'won')]), won: ending('victory') },
        }),
        { chapters: [chapter('one', 'start'), chapter('two', 'dawn'), chapter('three', 'dusk')] },
      );
    expect(skipping('dusk')).toEqual([]);
    expect(skipping('won')).toEqual(['sections.start.choices.1.to']);
  });

  it('knows what a chapter may carry', () => {
    expect(
      two(
        inTwo({
          stats: ['luck', { stat: 'fame', steps: [1] }],
          items: ['rope'],
          keywords: ['odd', 'warned', 'warned'],
          variables: ['name'],
          calendar: true,
        }),
      ),
    ).toEqual([
      'chapters.1.carries.stats.0',
      'chapters.1.carries.stats.1',
      'chapters.1.carries.items.0',
      'chapters.1.carries.keywords.2',
      'chapters.1.carries.keywords.0',
      'chapters.1.carries.variables.0',
      'chapters.1.carries.calendar',
    ]);
    expect(two(inTwo({ stats: ['money', { stat: 'money', steps: [1] }] }))).toEqual([
      'chapters.1.carries.stats.1',
    ]);
    expect(two(inTwo({ stats: [{ stat: 'money', steps: [] }] }))).not.toEqual([]);
  });

  it('carries the visits to places left for good only, through every chapter in between', () => {
    expect(two(inTwo({ visited: ['start'] }))).toEqual([]);
    expect(two(inTwo({ visited: ['start', 'start'] }))).toEqual(['chapters.1.carries.visited.1']);
    expect(two(inTwo({ visited: ['nowhere', 'won'] }))).toEqual([
      'chapters.1.carries.visited.0',
      'chapters.1.carries.visited.1',
    ]);
    const three = (second: Json) =>
      issuesOf(
        placed({
          one: { start: choices([choice('go', 'dawn')]) },
          two: { dawn: choices([choice('go', 'dusk')]) },
          three: { dusk: ending('victory') },
        }),
        {
          chapters: [
            chapter('one', 'start'),
            chapter('two', 'dawn', second),
            chapter('three', 'dusk', { visited: ['dawn', 'start'] }),
          ],
        },
      );
    expect(three({ visited: ['start'] })).toEqual([]);
    expect(three({})).toEqual(['chapters.2.carries.visited.1']);

    // With two in between, either may be the one that does not.
    const four = (second: Json, third: Json) =>
      issuesOf(
        placed({
          one: { start: choices([choice('go', 'dawn')]) },
          two: { dawn: choices([choice('go', 'noon')]) },
          three: { noon: choices([choice('go', 'dusk')]) },
          four: { dusk: ending('victory') },
        }),
        {
          chapters: [
            chapter('one', 'start'),
            chapter('two', 'dawn', second),
            chapter('three', 'noon', third),
            chapter('four', 'dusk', { visited: ['start'] }),
          ],
        },
      );
    const start = { visited: ['start'] };
    expect(four(start, start)).toEqual([]);
    expect(four(start, {})).toEqual(['chapters.3.carries.visited.0']);
    expect(four({}, start)).toEqual([
      'chapters.2.carries.visited.0',
      'chapters.3.carries.visited.0',
    ]);
  });

  it('lets nothing be carried into the first chapter', () => {
    const chapters = [chapter('one', 'start', { stats: ['money'] }), chapter('two', 'dawn')];
    expect(two({ chapters })).toEqual(['chapters.0.carries']);
  });

  it('names each chapter once', () => {
    const chapters = [chapter('one', 'start'), chapter('one', 'dawn')];
    expect(two({ chapters })).toContain('chapters.1.id');
  });
});

describe('a fight across the start of a chapter', () => {
  it('begins afresh there', () => {
    const story = parseStory(
      rawStory(
        placed({
          one: { start: choices([choice('go', 'arena')]) },
          two: {
            arena: {
              type: 'combat',
              textKey: 't',
              enemy: { nameKey: 'e', attack: 1, health: 3 },
              victory: { to: 'won' },
              defeat: { to: 'won' },
            },
            won: ending('victory'),
          },
        }),
        {
          combat: { ...combatRules, dice: d6(1) },
          chapters: [chapter('one', 'start'), chapter('two', 'arena')],
        },
      ),
    );
    const engine = createEngine(story);

    expect(engine.replay({ seed: 1 }, [pick('go')])).toMatchObject({ enemyHealth: 3 });
  });
});
