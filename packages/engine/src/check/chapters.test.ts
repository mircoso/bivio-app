/** What the checker says of a book in chapters. */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { longStory } from '../testing/long-story';
import { calendar, choice, choices, combatRules, ending, rawStory } from '../testing/story';
import { explore } from './explore';
import { reviewStory, type CheckOptions } from './index';

type Json = Record<string, unknown>;

const chapter = (id: string, start: string, carries?: Json): Json => ({
  id,
  titleKey: 'story.title',
  start,
  ...(carries && { carries }),
});
const placed = (lists: Record<string, Record<string, Json>>) =>
  Object.fromEntries(
    Object.entries(lists).flatMap(([id, sections]) =>
      Object.entries(sections).map(([name, section]) => [name, { ...section, chapter: id }]),
    ),
  );
const add = (keyword: string, when?: Json) => ({
  type: 'addKeyword',
  keyword,
  ...(when && { when }),
});
const has = (keyword: string) => ({ type: 'keyword', keyword });
const owes = (atLeast = 1) => ({ type: 'stat', stat: 'money', atLeast });
const pay = (by: number) => ({ type: 'changeStat', stat: 'money', by });

const review = (raw: Json, options?: CheckOptions, texts: Json = {}, walkthroughs?: Json[]) =>
  reviewStory(
    { story: raw, locales: { it: texts }, ...(walkthroughs && { walkthroughs: { walkthroughs } }) },
    options,
  );
/** The books here have few texts, and declare more than they use. */
const ASIDE = ['missing-text-key', 'unused-text-key', 'unused-declaration', 'variable-never-set'];
const found = (raw: Json, texts?: Json) =>
  review(raw, {}, texts)
    .findings.filter(({ code }) => !ASIDE.includes(code))
    .map(({ code, location }) => `${code} ${location.path}`);

/** Two chapters: `first` are the ways out of the start, `second` the page the other begins on. */
const book = (first: Json[], second: Record<string, Json>, carries?: Json, extra: Json = {}) =>
  rawStory(
    placed({
      one: {
        start: choices(first),
        ...(first.some(({ to }) => to === 'shed') && { shed: choices([choice('back', 'start')]) }),
      },
      two: { won, ...second },
    }),
    {
      keywords: ['warned', 'owed'],
      calendar,
      variables: { name: {} },
      chapters: [chapter('one', 'start'), chapter('two', 'dawn', carries)],
      ...extra,
    },
  );
const more = (...names: string[]) => ({
  effects: names.map((stat) => ({ type: 'changeStat', stat, by: 1 })),
});
const go = choice('go', 'dawn');
const won = ending('victory');
const end = choice('end', 'won');

describe('a book too long to be explored in one piece', () => {
  // Every chapter has a little more than 3200 states when the stats are in them, as they are here:
  // followed by themselves they make no states, and what is said of these would not be seen.
  const CAP = 4000;
  const inStates = { apart: false };

  it('is explored whole chapter by chapter, and in no other way', () => {
    const story = parseStory(longStory(6));

    const pieces = explore(story, CAP, new Set(), inStates);
    const whole = explore(story, CAP, new Set(), { ...inStates, inOnePiece: true });
    const uncut = explore(parseStory(longStory(6, false)), CAP, new Set(), inStates);

    expect(pieces).toMatchObject({ complete: true, findings: [] });
    expect(pieces.states).toBeGreaterThan(2 * CAP);
    expect(pieces.chapters?.every(({ states }) => states < CAP)).toBe(true);
    for (const { complete, states } of [whole, uncut]) {
      expect({ complete, states }).toEqual({ complete: false, states: CAP });
    }
  });

  it('says how many ways lead into each chapter, and what multiplies them', () => {
    const report = explore(parseStory(longStory(6)), CAP, new Set(), inStates);

    expect(report.complete).toBe(true);
    // Five values of the friendship, and whether there is a debt.
    expect(report.chapters?.map(({ id, entries }) => [id, entries])).toEqual([
      ['one', 1],
      ['two', 10],
      ['three', 10],
    ]);
    expect(report.chapters?.[1]?.multiplied).toEqual([
      { things: [{ kind: 'stat', name: 'bond' }], times: 5 },
      { things: [{ kind: 'stat', name: 'debt' }], times: 2 },
    ]);
    expect(report.chapters?.[0]?.multiplied).toEqual([]);
  });

  /** What multiplies the entries of the second of two chapters, which asks for all it carries. */
  const multiplied = (first: Json[], carries: Json, asked: Json[], extra: Json) => {
    const dawn = choices([choice('ask', 'won', { when: { type: 'any', of: asked } }), end]);
    const story = parseStory(book([...first, go], { dawn }, carries, extra));
    return explore(story, 1_000_000, new Set(), inStates).chapters?.[1];
  };
  const numbers = (names: string[], max: number) => ({
    stats: Object.fromEntries(names.map((name) => [name, { nameKey: 't', initial: 0, max }])),
  });
  const every = (names: string[], values: number) =>
    names.flatMap((stat) =>
      Array.from({ length: values }, (_, i) => ({ type: 'stat', stat, atLeast: i + 1 })),
    );

  it('names together the things that change together', () => {
    const names = ['coins', 'spent'];
    expect(
      multiplied(
        [choice('buy', 'start', more(...names))],
        { stats: names },
        every(names, 200),
        numbers(names, 200),
      ),
    ).toMatchObject({
      entries: 201,
      multiplied: [
        {
          things: [
            { kind: 'stat', name: 'coins' },
            { kind: 'stat', name: 'spent' },
          ],
          times: 201,
        },
      ],
    });
  });

  it('keeps apart the groups that have nothing to do with each other', () => {
    const names = ['a', 'b', 'c', 'd', 'e'];
    const found = multiplied(
      [
        choice('one', 'start', more('a', 'b')),
        choice('two', 'start', more('c', 'd')),
        choice('three', 'start', more('e')),
      ],
      { stats: names },
      every(names, 4),
      numbers(names, 4),
    );
    expect(found?.entries).toBe(125);
    expect(
      found?.multiplied.map(({ things, times }) => [things.map(({ name }) => name), times]),
    ).toEqual([
      [['a', 'b'], 5],
      [['c', 'd'], 5],
      [['e'], 5],
    ]);
  });

  it('names all that varies, also what adds nothing to the rest, and only that', () => {
    // Being rich says nothing more than the coins do; the fame is never asked about.
    const found = multiplied(
      [
        choice('buy', 'start', more('coins', 'fame')),
        choice('boast', 'start', {
          when: { type: 'stat', stat: 'coins', atLeast: 3 },
          effects: [add('warned')],
        }),
      ],
      { stats: ['coins', 'fame'], keywords: ['warned', 'owed'] },
      [...every(['coins'], 4), has('warned'), has('owed')],
      numbers(['coins', 'fame'], 4),
    );
    expect(found?.entries).toBe(7);
    expect(found?.multiplied.flatMap(({ things }) => things.map(({ name }) => name))).toEqual([
      'coins',
      'warned',
    ]);
  });

  it('counts how many there are of an item, and the places seen', () => {
    const found = multiplied(
      [
        choice('take', 'start', { effects: [{ type: 'addItem', item: 'potion' }] }),
        choice('look', 'shed'),
      ],
      { items: ['potion'], visited: ['shed'] },
      [
        ...[1, 2, 3].map((atLeast) => ({ type: 'item', item: 'potion', atLeast })),
        { type: 'visited', section: 'shed' },
      ],
      { items: { potion: { nameKey: 't', max: 3 } } },
    );
    expect(found).toMatchObject({
      entries: 8,
      multiplied: [
        { things: [{ kind: 'item', name: 'potion' }], times: 4 },
        { things: [{ kind: 'section', name: 'shed' }], times: 2 },
      ],
    });
  });

  it('says which chapter was too much, and vouches for none after it', () => {
    const { findings, report } = review(longStory(6), { maxStates: 50, randomGames: 20 });

    expect(findings.filter(({ code }) => code === 'exploration-incomplete')).toEqual([
      expect.objectContaining({
        location: { path: 'chapters.0' },
        details: { chapter: 'one', states: '50' },
      }),
      expect.objectContaining({ location: { path: 'chapters.1' } }),
      expect.objectContaining({ location: { path: 'chapters.2' } }),
    ]);
    expect(report?.chapters?.map(({ complete }) => complete)).toEqual([false, false, false]);
    expect(findings.map(({ code }) => code)).not.toContain('section-never-entered');
  });

  it('says so of a chapter with more ways in than the states allowed', () => {
    const ways = [0, 1, 2, 3, 4].map((by) =>
      choice(`more-${by}`, 'dawn', { effects: [{ type: 'changeStat', stat: 'fame', by }] }),
    );
    const know = choice('ask', 'won', { when: { type: 'stat', stat: 'fame', atLeast: 9 } });
    const raw = rawStory(
      placed({ one: { start: choices(ways) }, two: { dawn: choices([know]), won } }),
      {
        stats: { fame: { nameKey: 't', initial: 0 } },
        chapters: [chapter('one', 'start'), chapter('two', 'dawn', { stats: ['fame'] })],
      },
    );
    const explored = (cap: number) => {
      const { chapters, findings } = explore(parseStory(raw), cap, new Set(), inStates);
      const codes = findings.map(({ code, location }) => `${code} ${location.path}`);
      return [chapters?.map(({ entries, seen }) => [entries, seen]), codes];
    };

    const shut = 'choice-never-available sections.dawn.choices.0';
    const locks = ['soft-lock sections.start', 'soft-lock sections.dawn'];
    expect(explored(5)).toEqual([
      [
        [1, true],
        [5, true],
      ],
      [shut, 'section-never-entered sections.won', ...locks],
    ]);
    // Four of the five are seen: dead ends all, but nothing more is certain.
    expect(explored(4)).toEqual([
      [
        [1, true],
        [4, false],
      ],
      ['exploration-incomplete chapters.1', 'soft-lock sections.dawn'],
    ]);
    const cut = (cap: number) => {
      const { chapters, findings } = explore(parseStory(raw), cap, new Set(), inStates);
      const { details } = findings.find(({ code }) => code === 'exploration-incomplete') ?? {};
      return [chapters?.map(({ allEntries }) => allEntries), details];
    };
    expect(cut(5)).toEqual([[true, true], undefined]);
    const details = { chapter: 'two', states: '4', entries: '4', moreEntries: 'true' };
    expect(cut(4)).toEqual([[true, false], details]);
  });

  it('knows the entries that fill the limit exactly from those that are too many', () => {
    const ways = [0, 1, 2].map((by) => choice(`w-${by}`, 'dawn', { effects: [pay(by)] }));
    const raw = book(
      ways,
      { dawn: choices([choice('ask', 'dusk', { when: owes(7) }), end]), dusk: choices([end]) },
      { stats: ['money'] },
    );
    const { chapters, findings } = explore(parseStory(raw), 3, new Set(), inStates);

    expect(chapters?.[1]).toMatchObject({ entries: 3, allEntries: true, seen: false });
    expect(findings[0]?.details).toEqual({ chapter: 'two', states: '3', entries: '3' });
  });

  it('does not vouch for the dead ends of a chapter that leads to one cut short', () => {
    const steps = Array.from({ length: 30 }, (_, i) => `s${i}`);
    const last = choices([
      choice('on', 'won', { when: { type: 'not', condition: has('warned') } }),
      choice('stay', 's29'),
    ]);
    const story = book(
      [choice('bad', 'pit', { effects: [add('warned')] }), go],
      {
        dawn: choices([choice('on', 's0')]),
        ...Object.fromEntries(
          steps.map((name, i) => [name, i === 29 ? last : choices([choice('on', `s${i + 1}`)])]),
        ),
      },
      { keywords: ['warned'] },
    );
    (story.sections as Json).pit = { ...choices([go]), chapter: 'one' };
    const at = (cap: number) => {
      const { chapters, findings } = explore(parseStory(story), cap, new Set());
      const locks = findings.filter(({ code }) => code === 'soft-lock');
      const cut = findings.filter(({ code }) => code === 'exploration-incomplete');
      return {
        cut: cut.map(({ details }) => details),
        locks: locks.map(({ location }) => location.path),
        chapters: chapters?.map(({ seen, complete }) => [seen, complete]),
      };
    };

    expect(at(100)).toEqual({
      cut: [],
      locks: ['sections.pit', 'sections.dawn', ...steps.map((name) => `sections.${name}`)],
      chapters: [
        [true, true],
        [true, true],
      ],
    });
    // All of the first chapter has been seen; whether its ways end, the second would tell. What was
    // too much is the second itself, not the two ways into it.
    expect(at(20)).toEqual({
      cut: [{ chapter: 'two', states: '20' }],
      locks: [],
      chapters: [
        [true, false],
        [false, false],
      ],
    });
  });

  it('vouches for a chapter before one cut short when it does not lead there', () => {
    const steps = Array.from({ length: 30 }, (_, i) => `s${i}`);
    const raw = rawStory(
      placed({
        one: { start: choices([choice('left', 'dawn'), choice('right', 'dusk')]) },
        two: { dawn: choices([choice('end', 'home')]), home: won },
        three: {
          dusk: choices([choice('on', 's0')]),
          ...Object.fromEntries(
            steps.map((name, i) => [name, choices([choice('on', steps[i + 1] ?? 'won')])]),
          ),
          won,
        },
      }),
      { chapters: [chapter('one', 'start'), chapter('two', 'dawn'), chapter('three', 'dusk')] },
    );

    const { chapters } = explore(parseStory(raw), 20, new Set());

    expect(chapters?.map(({ seen, complete }) => [seen, complete])).toEqual([
      [true, false],
      [true, true],
      [false, false],
    ]);
  });

  it('counts what was played in each chapter', () => {
    const walk = {
      name: 'to the end',
      actions: ['leave', 'leave', 'leave', 'alone'],
      reach: { ending: 'poor' },
    };

    const { report } = review(longStory(1), {}, {}, [walk]);

    expect(report?.walkthroughs).toEqual({ passed: 1, total: 1 });
    expect(report?.chapters?.map(({ coverage }) => coverage?.sections)).toEqual([
      { done: 1, total: 2 },
      { done: 1, total: 2 },
      { done: 3, total: 5 },
    ]);
    expect(report?.chapters?.[2]?.coverage?.endings).toEqual({ done: 1, total: 2 });
  });

  it('has no report by chapter when it has no chapters', () => {
    expect(review(longStory(1, false)).report?.chapters).toBeNull();
  });
});

describe('what is found across chapters', () => {
  it.each([
    [
      'stat',
      { type: 'changeStat', stat: 'fame', by: 1 },
      { type: 'stat', stat: 'fame', atLeast: 1 },
    ],
    ['item', { type: 'addItem', item: 'coin' }, { type: 'item', item: 'coin', atLeast: 1 }],
  ])(
    'how much of a %s there must be to reach a step, however little is asked',
    (kind, more, any) => {
      const raw = book(
        [choice('more', 'start', { effects: [more] }), go],
        { dawn: choices([choice('any', 'won', { when: any }), end]) },
        { [`${kind}s`]: [{ [kind]: kind === 'stat' ? 'fame' : 'coin', steps: [3] }] },
        { stats: { fame: { nameKey: 't', initial: 0 } }, items: { coin: { nameKey: 't' } } },
      );

      expect(found(raw)).toEqual([]);
      // The stat is followed by itself: what is counted is the same either way.
      expect(review(raw).report?.chapters?.map(({ counted }) => counted)).toEqual([4, 3]);
    },
  );

  it('a dead end that only what is carried makes', () => {
    const raw = book(
      [choice('lend', 'start', { effects: [pay(-5)] }), go],
      { dawn: choices([choice('end', 'won', { when: owes() }), choice('stay', 'dawn')]) },
      { stats: ['money'] },
    );

    const { findings } = review(raw);
    const locks = findings.filter(({ code }) => code === 'soft-lock');

    // From the start too, once the money is lent.
    expect(locks.map(({ location, details }) => [location.path, details.actions])).toEqual([
      ['sections.start', 'lend'],
      ['sections.dawn', 'lend > go'],
    ]);
  });

  it('a dead end in the first chapter, when all it leads to is one of the second', () => {
    const raw = book(
      [choice('lend', 'shut', { effects: [pay(-5)] }), go],
      { dawn: choices([choice('end', 'won', { when: owes() }), choice('stay', 'dawn')]) },
      { stats: ['money'] },
    );
    (raw.sections as Json).shut = { ...choices([go]), chapter: 'one' };

    expect(found(raw)).toEqual(['soft-lock sections.shut', 'soft-lock sections.dawn']);
  });

  it('a chapter no game reaches', () => {
    const raw = book([choice('go', 'dawn', { when: has('owed') }), choice('stop', 'over')], {
      dawn: choices([end]),
    });
    (raw.sections as Json).over = { ...ending('defeat'), chapter: 'one' };

    expect(found(raw)).toEqual([
      'chapter-never-entered chapters.1',
      'choice-never-available sections.start.choices.0',
    ]);
  });

  it('what a later game finds with what an earlier one found in a later chapter', () => {
    const raw = book(
      [go, choice('again', 'attic', { when: { type: 'secretDiscovered', secret: 'map' } })],
      {
        dawn: choices([
          choice('dig', 'won', { effects: [{ type: 'discoverSecret', secret: 'map' }] }),
        ]),
      },
    );
    (raw.sections as Json).attic = { ...choices([go]), chapter: 'one' };

    const { findings, report } = review(raw);

    expect(findings.filter(({ code }) => !ASIDE.includes(code))).toEqual([]);
    expect(report?.chapters?.map(({ entries }) => entries)).toEqual([2, 2]);
    expect(report?.chapters?.[1]?.multiplied).toEqual([
      { things: [{ kind: 'memory', name: '' }], times: 2 },
    ]);
  });

  it('nothing wrong with a threshold that has one target in each chapter', () => {
    const health = { nameKey: 'stat.health', initial: 4, max: 4 };
    const hurt = (to: string) =>
      choice('hurt', to, { effects: [{ type: 'changeStat', stat: 'health', by: -2 }] });
    const raw = book([hurt('start'), go], { dawn: choices([hurt('dawn'), end]) }, undefined, {
      stats: {
        health: {
          ...health,
          triggers: [
            { atMost: 0, to: 'grave' },
            { atMost: 0, to: 'pit' },
          ],
        },
      },
    });
    Object.assign(raw.sections as Json, {
      grave: { ...ending('defeat'), chapter: 'one' },
      pit: { ...ending('defeat'), chapter: 'two' },
    });

    // It starts at 4 again in the second chapter, and goes down there too.
    expect(found(raw)).toEqual([]);
  });

  it('a threshold of the calendar whose moment comes only where it does not work', () => {
    const late = { effects: [{ type: 'advanceTime', slots: 3 }] };
    const raw = book([choice('late', 'start', late), go], { dawn: choices([end]) }, undefined, {
      calendar: { ...calendar, triggers: [{ id: 'bell', atLeast: { day: 2 }, to: 'horn' }] },
    });
    (raw.sections as Json).horn = { ...choices([end]), chapter: 'two' };

    expect(found(raw)).toEqual([
      'threshold-never-reached calendar.triggers.0',
      'section-never-entered sections.horn',
    ]);
  });

  it('nothing against a first chapter that a later one, cut short, may open more of', () => {
    const steps = Array.from({ length: 30 }, (_, i) => `s${i}`);
    const learnt = { onEnter: [{ type: 'discoverSecret', secret: 'map' }] };
    const raw = book(
      [choice('known', 'start', { when: { type: 'secretDiscovered', secret: 'map' } }), go],
      {
        dawn: choices([choice('on', 's0')]),
        ...Object.fromEntries(
          steps.map((name, i) => [
            name,
            choices([choice('on', steps[i + 1] ?? 'won')], i === 29 ? learnt : {}),
          ]),
        ),
      },
    );
    const at = (cap: number) => {
      const { findings, chapters } = explore(parseStory(raw), cap, new Set());
      return [
        findings.map(({ code }) => code),
        chapters?.map(({ seen, allEntries }) => [seen, allEntries]),
      ];
    };
    const sure = [true, true];
    const unsure = [false, false];

    expect(at(100)).toEqual([[], [sure, sure]]);
    // The secret is beyond what has been seen: a later game may know it, and begin with it.
    expect(at(20)).toEqual([['exploration-incomplete'], [unsure, unsure]]);
  });

  it('nothing wrong with a chapter that a threshold already holding brings to its end', () => {
    const stay = { dawn: choices([choice('stay', 'dawn')]), jail: ending('defeat') };
    const inTwoSteps = (first: Json, carries: Json, extra: Json) => {
      const raw = book([choice('on', 'yard', first)], stay, carries, extra);
      (raw.sections as Json).yard = { ...choices([go]), chapter: 'one' };
      return found(raw).filter((line) => !line.endsWith('sections.won'));
    };
    // The reader is taken away before choosing.
    const gone = ['choice-never-available sections.dawn.choices.0'];
    const poor = [{ atMost: 0, to: 'jail' }];

    expect(
      inTwoSteps(
        { effects: [pay(-5)] },
        { stats: ['money'] },
        { stats: { money: { nameKey: 't', initial: 5, triggers: poor } } },
      ),
    ).toEqual(gone);
    expect(
      inTwoSteps(
        { effects: [{ type: 'advanceTime', slots: 3 }] },
        { calendar: true },
        { calendar: { ...calendar, triggers: [{ id: 'late', atLeast: { day: 2 }, to: 'jail' }] } },
      ),
    ).toEqual(gone);
  });

  it('nothing wrong with a threshold that leads out of where it works, or into a chapter', () => {
    const spend = choice('spend', 'start', { effects: [pay(-5)] });
    const poor = (to: string) => ({
      stats: { money: { nameKey: 't', initial: 5, triggers: [{ atMost: 0, to }] } },
    });
    const ruin = book([spend, go], { dawn: choices([end]) }, {}, poor('ruin'));
    (ruin.sections as Json).ruin = { ...choices([go]), chapter: 'one' };
    expect(found(ruin)).toEqual([]);

    const second = { dawn: choices([choice('on', 'dusk')]), dusk: choices([end]) };
    expect(found(book([spend, go], second, { stats: ['money'] }, poor('dawn')))).toEqual([]);
  });

  it('steps a stat or an item can never have', () => {
    const raw = book(
      [go],
      { dawn: choices([end]) },
      {
        stats: [{ stat: 'health', steps: [-1, 5, 11] }],
        items: [{ item: 'lamp', steps: [1, 3] }],
      },
      { items: { lamp: { nameKey: 'item.lamp', max: 2 } } },
    );

    expect(found(raw)).toEqual([
      'impossible-step chapters.1.carries.stats.0.steps.0',
      'impossible-step chapters.1.carries.stats.0.steps.2',
      'impossible-step chapters.1.carries.items.0.steps.1',
    ]);
  });

  it('ways that chapters forbid, without playing the book', () => {
    const raw = book([go, choice('skip', 'won')], { dawn: choices([end, choice('b', 'start')]) });

    const { findings, report } = review(raw);

    expect(report).toBeNull();
    expect(
      findings
        .filter(({ code }) => code.startsWith('chapter'))
        .map(({ code, details }) => [code, details]),
    ).toEqual([
      ['chapter-side-entry', { to: 'won', chapter: 'two', start: 'dawn' }],
      ['chapter-way-back', { to: 'start', chapter: 'one' }],
    ]);
  });
});

describe('something asked about that was left behind', () => {
  const gain = choice('gain', 'start', { effects: [add('warned')] });
  const asks = (condition: Json) => choices([choice('ask', 'won', { when: condition }), end]);
  const only = (codes: string[], lines: string[]) =>
    lines.filter((line) => codes.includes(line.split(' ')[0] as string));
  const left = (raw: Json, texts?: Json) =>
    only(['not-carried', 'may-not-be-carried'], found(raw, texts));

  it('is an error where nothing in the chapter can have brought it back', () => {
    const raw = book([gain, go], { dawn: asks(has('warned')) });
    expect(left(raw)).toEqual(['not-carried sections.dawn.choices.0.when']);
    expect(left(book([gain, go], { dawn: asks(has('warned')) }, { keywords: ['warned'] }))).toEqual(
      [],
    );
  });

  it('is nothing when no chapter before had it, or when it has always been set by then', () => {
    expect(left(book([go], { dawn: asks(has('warned')) }))).toEqual([]);
    const set = { dawn: { ...asks(has('warned')), onEnter: [add('warned')] } };
    expect(left(book([gain, go], set))).toEqual([]);
  });

  it('is a warning when it has been set on some ways only', () => {
    const raw = book([gain, go], {
      dawn: choices([choice('set', 'dusk', { effects: [add('warned')] }), choice('no', 'dusk')]),
      dusk: asks(has('warned')),
    });
    expect(left(raw)).toEqual(['may-not-be-carried sections.dusk.choices.0.when']);
    const both = book([gain, go], {
      dawn: choices([
        choice('set', 'dusk', { effects: [add('warned')] }),
        choice('unset', 'dusk', { effects: [{ type: 'removeKeyword', keyword: 'warned' }] }),
      ]),
      dusk: asks(has('warned')),
    });
    expect(left(both)).toEqual([]);
    const perhaps = {
      dawn: { ...asks(has('warned')), onEnter: [add('warned', has('owed'))] },
    };
    expect(left(book([gain, go], perhaps))).toEqual([
      'may-not-be-carried sections.dawn.choices.0.when',
    ]);
  });

  it('takes what the start of a chapter sets on the first visit as always set', () => {
    const first = { onEnter: [add('warned', { type: 'firstVisit' })] };
    const back = choice('back', 'dawn', { when: has('warned') });
    const hub = { dawn: { ...choices([back, end]), ...first } };
    expect(left(book([gain, go], hub))).toEqual([]);

    const elsewhere = {
      dawn: choices([choice('on', 'dusk')]),
      dusk: { ...asks(has('warned')), ...first },
    };
    expect(left(book([gain, go], elsewhere))).toEqual([
      'may-not-be-carried sections.dusk.choices.0.when',
    ]);
  });

  it('takes a stat that is set as set, and one that is changed by some amount as not', () => {
    const lend = choice('lend', 'start', { effects: [pay(-1)] });
    const dawn = (effect: Json) => ({ dawn: { ...asks(owes()), onEnter: [effect] } });
    expect(left(book([lend, go], dawn({ type: 'setStat', stat: 'money', value: 2 })))).toEqual([]);
    expect(left(book([lend, go], dawn(pay(1))))).toEqual([
      'may-not-be-carried sections.dawn.choices.0.when',
    ]);
  });

  it('sees the parts of a text, and nothing of a page no way leads to', () => {
    const body = [{ textKey: 'section.text' }, { textKey: 'section.text', when: has('warned') }];
    const raw = book([gain, go], {
      dawn: { ...choices([end]), textKey: undefined, body },
      lost: asks(has('warned')),
    });
    expect(left(raw)).toEqual(['not-carried sections.dawn.body.1.when']);
  });

  it('sees the conditions of the effects on entering before those effects', () => {
    const onEnter = [add('owed', has('warned')), add('warned')];
    const raw = book([gain, go], { dawn: { ...choices([end]), onEnter } });
    expect(left(raw)).toEqual(['not-carried sections.dawn.onEnter.0.when']);
  });

  it('sees every kind of thing', () => {
    const first = [
      choice('all', 'start', {
        effects: [pay(-1), { type: 'addItem', item: 'lamp' }, { type: 'advanceTime', slots: 1 }],
      }),
      go,
    ];
    const conditions = [
      owes(),
      { type: 'item', item: 'lamp', atLeast: 1 },
      { type: 'day', atLeast: 2 },
      { type: 'timeSlot', slot: 'evening' },
      { type: 'visited', section: 'start' },
    ];
    const raw = book(first, { dawn: asks({ type: 'any', of: conditions }) });
    expect(left(raw)).toEqual(
      conditions.map((_, i) => `not-carried sections.dawn.choices.0.when.of.${i}`),
    );
    const carried = { stats: ['money'], items: ['lamp'], calendar: true };
    expect(left(book(first, { dawn: asks({ type: 'any', of: conditions }) }, carried))).toEqual([
      'not-carried sections.dawn.choices.0.when.of.4',
    ]);
    const visits = { ...carried, visited: ['start'] };
    expect(left(book(first, { dawn: asks({ type: 'any', of: conditions }) }, visits))).toEqual([]);
  });

  it('sees the stats of checks and of fights', () => {
    const train = choice('train', 'start', {
      effects: [{ type: 'changeStat', stat: 'skill', by: 1 }],
    });
    const check = { rule: 'roll-under', dice: { count: 1, sides: 6 }, stat: 'skill' };
    const raw = book(
      [train, go],
      {
        dawn: {
          type: 'check',
          textKey: 't',
          check,
          success: { to: 'duel' },
          failure: { to: 'duel' },
        },
        duel: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 't', attack: 1, health: 1 },
          victory: { to: 'won' },
          defeat: { to: 'won' },
        },
      },
      undefined,
      { combat: combatRules },
    );
    expect(left(raw)).toEqual([
      'not-carried sections.dawn.check.stat',
      'not-carried sections.duel.enemy',
    ]);
  });

  it('sees what a fight changes, and the pages only a threshold leads to', () => {
    const fight = {
      type: 'combat',
      textKey: 't',
      enemy: { nameKey: 't', attack: 1, health: 1 },
      victory: { to: 'dawn' },
      defeat: { to: 'dawn' },
    };
    const hurt = { type: 'stat', stat: 'health', atMost: 9 };
    const raw = book([], { dawn: asks(hurt) }, undefined, { combat: combatRules });
    (raw.sections as Json).start = { ...fight, chapter: 'one' };
    expect(left(raw)).toEqual(['not-carried sections.dawn.choices.0.when']);

    const spend = choice('spend', 'dawn', { effects: [pay(-5)] });
    const second = { dawn: choices([spend, end]), poor: asks(has('warned')) };
    const stats = { money: { nameKey: 't', initial: 5, triggers: [{ atMost: 0, to: 'poor' }] } };
    expect(left(book([gain, go], second, undefined, { stats }))).toEqual([
      'not-carried sections.poor.choices.0.when',
    ]);
  });

  it('sees an item taken away that cannot be there', () => {
    const lamp = [{ type: 'addItem', item: 'lamp' }];
    const give = [{ type: 'removeItem', item: 'lamp' }];
    const raw = book([choice('take', 'dawn', { effects: lamp }), go], {
      dawn: choices([choice('give', 'won', { effects: give })]),
    });
    expect(left(raw)).toEqual(['may-not-be-carried sections.dawn.choices.0.effects.0']);
  });

  it('sees the answers used in the texts of a page', () => {
    const texts = { 'section.text': 'Hello', hi: 'Hello, {name}', bye: 'Goodbye, {name}' };
    const raw = book(
      [],
      { dawn: choices([{ ...end, textKey: 'bye' }], { textKey: 'hi' }) },
      undefined,
    );
    (raw.sections as Json).start = {
      type: 'input',
      textKey: 'section.text',
      variable: 'name',
      next: { to: 'dawn' },
      chapter: 'one',
    };
    expect(left(raw, texts)).toEqual([
      'not-carried sections.dawn.textKey',
      'not-carried sections.dawn.choices.0.textKey',
    ]);
    (raw.chapters as Json[])[1] = chapter('two', 'dawn', { variables: ['name'] });
    expect(left(raw, texts)).toEqual([]);
  });

  it('sees the answers in the names of the places left behind, which the map goes on showing', () => {
    const raw = book([], { dawn: choices([end]) });
    raw.sections = {
      ...(raw.sections as Json),
      start: {
        type: 'input',
        textKey: 't',
        variable: 'name',
        next: { to: 'home' },
        chapter: 'one',
      },
      home: { ...choices([go], { titleKey: 'home' }), chapter: 'one' },
    };
    expect(left(raw, { home: 'The house of {name}' })).toEqual([
      'may-not-be-carried sections.home.titleKey',
    ]);
  });

  it('sees what the map goes on saying of the chapters before', () => {
    const point = (id: string, section: string) => ({
      id,
      nameKey: 'story.title',
      x: 1,
      y: 1,
      sections: [section],
    });
    const seen = (section: string) => ({ type: 'visited', section });
    const second = { dawn: choices([end, choice('on', 'dusk')]), dusk: choices([end]) };
    const raw = book([gain, go], second, undefined, {
      map: {
        image: { src: 'images/map.svg', altKey: 'story.title', width: 10, height: 10 },
        points: [point('a', 'start'), point('b', 'dawn'), point('c', 'won'), point('d', 'dusk')],
        ways: [
          { between: ['a', 'b'], closed: { seenIn: ['start'], while: has('warned') } },
          { between: ['a', 'c'], closed: { seenIn: ['start'], while: seen('start') } },
          { between: ['b', 'c'], closed: { seenIn: ['start'], while: seen('dawn') } },
          { between: ['c', 'd'] },
        ],
      },
    });
    expect(left(raw)).toEqual([
      'may-not-be-carried map.ways.0.closed.while',
      'may-not-be-carried map.ways.1.closed.while',
    ]);
    // Of a visit that is carried, it goes on saying what is true.
    (raw.chapters as Json[])[1] = chapter('two', 'dawn', { visited: ['start'] });
    expect(left(raw)).toEqual(['may-not-be-carried map.ways.0.closed.while']);
  });

  it('sees a threshold that nothing in its chapter can bring about any more', () => {
    const raw = book(
      [choice('lend', 'start', { effects: [pay(-1)] }), go],
      { dawn: choices([end]), jail: ending('defeat') },
      undefined,
      {
        stats: {
          money: { nameKey: 'stat.money', initial: 5, triggers: [{ atMost: 0, to: 'jail' }] },
        },
      },
    );
    expect(left(raw)).toEqual(['not-carried stats.money.triggers.0']);
  });

  it('takes a value lowered by its steps as changed, even if nothing else changed it', () => {
    // The third chapter lowers 3 to 0; the fourth is reached from there or straight from the second.
    const at = (range: Json) => ({ type: 'stat', stat: 'fame', ...range });
    const raw = rawStory(
      placed({
        one: { start: choices([choice('more', 'start', more('fame')), go]) },
        two: { dawn: choices([choice('on', 'dusk'), choice('skip', 'night')]) },
        three: { dusk: choices([choice('on', 'night')]) },
        four: {
          night: choices([
            choice('low', 'won', { when: at({ atMost: 0 }) }),
            choice('same', 'won', { when: at({ atLeast: 3 }) }),
          ]),
          won,
        },
      }),
      {
        stats: { fame: { nameKey: 't', initial: 3, max: 9 } },
        chapters: [
          chapter('one', 'start'),
          chapter('two', 'dawn'),
          chapter('three', 'dusk', { stats: [{ stat: 'fame', steps: [5] }] }),
          chapter('four', 'night', { stats: ['fame'] }),
        ],
      },
    );

    expect(left(raw)).toEqual([
      'may-not-be-carried sections.night.choices.0.when',
      'may-not-be-carried sections.night.choices.1.when',
    ]);
    // Steps that leave the initial value as it is change nothing.
    (raw.chapters as Json[])[2] = chapter('three', 'dusk', {
      stats: [{ stat: 'fame', steps: [3] }],
    });
    expect(left(raw)).toEqual([
      'not-carried sections.night.choices.0.when',
      'not-carried sections.night.choices.1.when',
    ]);
  });

  it('sees the answers in what a picture shows, in the headings of the choices and on the map', () => {
    const point = (id: string, section: string, nameKey: string) => ({
      id,
      nameKey,
      x: 1,
      y: 1,
      sections: [section],
    });
    const area = (id: string, x: number, sections: string[], nameKey?: string) => ({
      id,
      ...(nameKey && { nameKey }),
      shape: { x, y: 0, width: 2, height: 10 },
      sections,
    });
    const raw = book(
      [],
      {
        dawn: choices([{ ...end, group: 'who' }], {
          image: { src: 'images/a.svg', altKey: 'window' },
        }),
      },
      undefined,
      {
        groups: [
          { id: 'who', titleKey: 'heading' },
          { id: 'other', titleKey: 'window' },
        ],
        map: {
          image: { src: 'images/map.svg', altKey: 'plan', width: 10, height: 10 },
          points: [point('a', 'start', 'house'), point('b', 'dawn', 'plain')],
          areas: [
            area('left', 0, ['start'], 'plain'),
            area('right', 5, ['dawn'], 'garden'),
            area('far', 7, ['won']),
          ],
        },
      },
    );
    (raw.sections as Json).start = {
      type: 'input',
      textKey: 't',
      variable: 'name',
      next: { to: 'dawn' },
      chapter: 'one',
    };
    const texts = {
      window: '{name} at the window',
      heading: 'What does {name} do?',
      plan: 'The town of {name}',
      house: 'The house of {name}',
      garden: 'The garden of {name}',
      plain: 'The square',
    };
    expect(left(raw, texts)).toEqual([
      'not-carried sections.dawn.image.altKey',
      'not-carried sections.dawn.choices.0.group',
      'may-not-be-carried map.image.altKey',
      'may-not-be-carried map.points.0.nameKey',
      'may-not-be-carried map.areas.1.nameKey',
    ]);
    (raw.chapters as Json[])[1] = chapter('two', 'dawn', { variables: ['name'] });
    expect(left(raw, texts)).toEqual([]);
  });

  it('says of an area of the map that its pages are all in a chapter never entered', () => {
    const area = (id: string, x: number, sections: string[]) => ({
      id,
      shape: { x, y: 0, width: 5, height: 10 },
      sections,
    });
    const point = { id: 'a', nameKey: 'story.title', x: 1, y: 1, sections: ['start'] };
    const raw = (way: Json) =>
      book([choice('stay', 'start'), way], { dawn: choices([end]) }, undefined, {
        map: {
          image: { src: 'images/map.svg', altKey: 'story.title', width: 10, height: 10 },
          points: [point],
          areas: [area('left', 0, ['start']), area('right', 5, ['dawn'])],
        },
      });
    const asked = ['chapter-never-entered', 'area-never-discovered'];
    expect(only(asked, found(raw({ ...go, when: has('warned') })))).toEqual([
      'chapter-never-entered chapters.1',
      'area-never-discovered map.areas.1',
    ]);
    expect(only(asked, found(raw(go)))).toEqual([]);
  });

  it('remembers it through a chapter that dropped it on the way', () => {
    const raw = rawStory(
      placed({
        one: { start: choices([gain, go]) },
        two: { dawn: choices([choice('on', 'dusk')]) },
        three: { dusk: asks(has('warned')), won: ending('victory') },
      }),
      {
        chapters: [
          chapter('one', 'start'),
          chapter('two', 'dawn'),
          chapter('three', 'dusk', { keywords: ['warned'] }),
        ],
      },
    );
    expect(left(raw)).toEqual(['not-carried sections.dusk.choices.0.when']);
  });
});
