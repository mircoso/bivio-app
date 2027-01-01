import { describe, expect, it } from 'vitest';
import { calendar, choice, choices, combatRules, d6, ending } from '../testing/story';
import type { CheckFinding } from './findings';
import { checkStory, findDuplicateKeys, type CheckOptions } from './index';

type Json = Record<string, unknown>;

function book(sections: Json, extra: Json = {}): Json {
  return {
    formatVersion: 1,
    id: 'sample',
    baseLanguage: 'it',
    titleKey: 'story.title',
    start: 'start',
    endings: { victory: { titleKey: 'ending.victory' } },
    sections,
    ...extra,
  };
}

/** A locale with a text for every key the story document mentions. */
function textsFor(document: unknown, texts: Record<string, string> = {}): Record<string, string> {
  if (typeof document === 'object' && document !== null) {
    for (const [name, value] of Object.entries(document)) {
      if (name === 'keywordNames') {
        Object.values(value as object).forEach((key) => (texts[key] = `Text of ${key}`));
      } else if (
        /^(textKey|nameKey|titleKey|descriptionKey|lockedTextKey)$/.test(name) &&
        typeof value === 'string'
      ) {
        texts[value] = `Text of ${value}`;
      } else {
        textsFor(value, texts);
      }
    }
  }
  return texts;
}

function check(
  story: unknown,
  locales?: Record<string, unknown>,
  options?: CheckOptions,
): CheckFinding[] {
  const texts = locales ?? { it: textsFor(story), en: textsFor(story) };
  return checkStory({ story, locales: texts }, options);
}

const only = (findings: CheckFinding[], code: string) =>
  findings.filter((found) => found.code === code);
const paths = (findings: CheckFinding[], code: string) =>
  only(findings, code).map((found) => found.location.path);

const sound = () => ({ start: choices([choice('go', 'end')]), end: ending('victory') });
/** A story whose start offers the given choices besides a way to the end. */
const offering = (list: unknown[], extra: Json = {}) =>
  book({ start: choices(list), end: ending('victory') }, extra);

const stat = (name: string, extra: Json = {}) => ({
  nameKey: `stat.${name}`,
  initial: 5,
  ...extra,
});
const lamp = { lamp: { nameKey: 'item.lamp' } };

describe('a sound book', () => {
  it('has no findings', () => {
    expect(check(book(sound()))).toEqual([]);
  });
});

describe('the format of the documents', () => {
  it('reports a story that does not follow the schema, with the place', () => {
    const story = book({ ...sound(), start: choices([choice('go', 'end', { efects: [] })]) });

    expect(check(story)).toEqual([
      expect.objectContaining({
        code: 'invalid-story',
        level: 'error',
        location: { path: 'sections.start.choices.0' },
      }),
    ]);
  });

  it('reports a format version it does not know', () => {
    const findings = check(book(sound(), { formatVersion: 2 }));

    expect(findings.map((found) => found.code)).toEqual(['unsupported-format-version']);
  });

  it('reports a locale that is not a map of texts, with its language', () => {
    const story = book(sound());
    const findings = check(story, { it: textsFor(story), en: { 'story.title': 3 } });

    expect(only(findings, 'invalid-locale')).toEqual([
      expect.objectContaining({ location: { language: 'en', path: 'story.title' } }),
    ]);
  });

  it('requires the locale of the base language', () => {
    const story = book(sound());

    expect(only(check(story, { en: textsFor(story) }), 'missing-base-locale')).toEqual([
      expect.objectContaining({ details: { language: 'it' } }),
    ]);
    expect(check(story, { it: textsFor(story) })).toEqual([]);
  });
});

describe('names used by the story', () => {
  it('reports a broken reference with what is missing', () => {
    const findings = check(offering([choice('go', 'end'), choice('lost', 'nowhere')]));

    expect(findings).toEqual([
      expect.objectContaining({
        code: 'broken-reference',
        level: 'error',
        location: { path: 'sections.start.choices.1.to' },
        details: { kind: 'section', name: 'nowhere' },
      }),
    ]);
  });

  it('reports a duplicated name', () => {
    const findings = check(offering([choice('go', 'end'), choice('go', 'end')]));

    expect(paths(findings, 'duplicate-name')).toEqual(['sections.start.choices.1.id']);
  });

  it('reports a section with both a text and a body', () => {
    const story = book({
      ...sound(),
      start: choices([choice('go', 'end')], { body: [{ textKey: 'section.more' }] }),
    });

    expect(paths(check(story), 'section-text')).toEqual(['sections.start']);
  });

  it('reports a mechanic used without its declaration', () => {
    const story = offering([
      choice('go', 'end'),
      choice('later', 'end', { when: { type: 'day', atLeast: 2 } }),
    ]);

    expect(only(check(story), 'missing-declaration')).toEqual([
      expect.objectContaining({ details: { kind: 'calendar' } }),
    ]);
  });
});

describe('the graph of sections', () => {
  it('reports a section nothing leads to', () => {
    const story = book({ ...sound(), attic: choices([choice('down', 'end')]) });

    expect(paths(check(story), 'unreachable-section')).toEqual(['sections.attic']);
  });

  it('counts the outcomes of checks, combats and answers, and trigger targets, as links', () => {
    const to = (target: string) => ({ to: target });
    const story = book(
      {
        start: {
          type: 'check',
          textKey: 't',
          check: rollUnder,
          success: to('a'),
          failure: to('b'),
        },
        a: { type: 'input', textKey: 't', variable: 'who', next: to('fight') },
        b: choices([choice('go', 'end')]),
        fight: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 'enemy.dog', attack: 1, health: 2 },
          victory: to('end'),
          defeat: to('c'),
          flee: to('d'),
        },
        c: choices([choice('go', 'end')]),
        d: choices([choice('go', 'end')]),
        faint: ending('victory'),
        end: ending('victory'),
      },
      {
        stats: { skill: stat('skill', { triggers: [{ atMost: 0, to: 'faint' }] }) },
        variables: { who: {} },
        combat: { ...combatRules, healthStat: 'skill' },
      },
    );

    expect(check(story)).toEqual([]);
  });

  it('reports sections from which no ending can be reached', () => {
    const story = book({
      start: choices([choice('go', 'end'), choice('wander', 'maze')]),
      maze: choices([choice('left', 'corner')]),
      corner: choices([choice('back', 'maze')]),
      end: ending('victory'),
    });

    expect(paths(check(story), 'no-way-to-ending')).toEqual(['sections.maze', 'sections.corner']);
  });

  it('accepts a loop with a way out', () => {
    const story = book({
      start: choices([choice('wander', 'maze')]),
      maze: choices([choice('back', 'start'), choice('out', 'end')]),
      end: ending('victory'),
    });

    expect(check(story)).toEqual([]);
  });

  it('accepts a loop that wears a stat down to a threshold which ends the story', () => {
    const tire = { effects: [{ type: 'changeStat', stat: 'breath', by: -1 }] };
    const story = book(
      { start: choices([choice('swim', 'start', tire)]), sunk: ending('victory') },
      { stats: { breath: stat('breath', { triggers: [{ atMost: 0, to: 'sunk' }] }) } },
    );

    expect(check(story)).toEqual([]);
  });

  it('counts the damage of a fight as a change to the health stat', () => {
    const story = book(
      {
        start: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 'enemy.dog', attack: 1, health: 2 },
          victory: { to: 'start' },
          defeat: { to: 'start' },
        },
        down: ending('victory'),
      },
      {
        stats: {
          skill: stat('skill'),
          life: stat('life', { triggers: [{ atMost: 1, to: 'down' }] }),
        },
        combat: { ...combatRules, healthStat: 'life' },
      },
    );

    expect(check(story)).toEqual([]);
  });

  it('does not count a threshold on a stat the loop never changes', () => {
    const story = book(
      { start: choices([choice('swim', 'start')]), sunk: ending('victory') },
      { stats: { breath: stat('breath', { triggers: [{ atMost: 0, to: 'sunk' }] }) } },
    );

    expect(paths(check(story), 'no-way-to-ending')).toEqual(['sections.start']);
  });
});

const rollUnder = { rule: 'roll-under', dice: d6(2), stat: 'skill' };

describe('choices that may all be locked', () => {
  const extra = {
    stats: {
      coins: stat('coins'),
      purse: stat('purse', { max: 8 }),
      rank: stat('rank', { min: 5 }),
    },
    items: lamp,
    keywords: ['warned', 'late'],
    calendar,
  };
  /** Nothing is played: what the conditions alone say. What playing shows is in `proven.test`. */
  const unplayed = { maxStates: 1, randomGames: 0 };
  const gated = (...conditions: unknown[]) => {
    const list = conditions.map((when, i) => choice(`c${i}`, 'end', { when }));
    return paths(check(offering(list, extra), undefined, unplayed), 'no-open-choice');
  };
  const coins = (bounds: Json) => ({ type: 'stat', stat: 'coins', ...bounds });
  const warned = { type: 'keyword', keyword: 'warned' };
  const late = { type: 'keyword', keyword: 'late' };
  const holding = { type: 'item', item: 'lamp', atLeast: 1 };
  const not = (condition: unknown) => ({ type: 'not', condition });
  const slot = (name: string) => ({ type: 'timeSlot', slot: name });
  const stuck = ['sections.start'];
  const purse = (bounds: Json) => ({ type: 'stat', stat: 'purse', ...bounds });
  const rank = (bounds: Json) => ({ type: 'stat', stat: 'rank', ...bounds });

  it.each([
    ['one condition only', [warned]],
    ['an upper bound alone', [coins({ atMost: 3 })]],
    ['a lower bound alone', [coins({ atLeast: 3 })]],
    ['a lower bound met from above', [coins({ atMost: 1 }), not(coins({ atLeast: 3 }))]],
    ['a gap between two ranges', [coins({ atMost: 3 }), coins({ atLeast: 5 })]],
    ['two independent conditions', [warned, late]],
    ['a time of day left out', [slot('morning'), slot('evening')]],
    ['two items short of one', [{ ...holding, atLeast: 2 }, not(holding)]],
    ['nothing for a first run', [{ type: 'endingsReached', atLeast: 1 }]],
  ])('is reported for %s', (_label, conditions) => {
    expect(gated(...conditions)).toEqual(stuck);
  });

  it.each([
    ['a condition and its negation', [warned, not(warned)]],
    ['ranges that meet', [coins({ atMost: 3 }), coins({ atLeast: 4 })]],
    ['a range that covers what the minimum allows', [coins({ atMost: 0 }), coins({ atLeast: 1 })]],
    ['every time of day', [slot('morning'), slot('afternoon'), slot('evening')]],
    ['a range that covers what the maximum allows', [purse({ atMost: 8 })]],
    ['bounds below the minimum', [rank({ atLeast: 3 }), rank({ atMost: 1 })]],
    ['an item carried or not', [holding, not(holding)]],
    [
      'the days before and after',
      [
        { type: 'day', atMost: 1 },
        { type: 'day', atLeast: 2 },
      ],
    ],
    ['all combinations', [{ type: 'all', of: [warned, late] }, not(warned), not(late)]],
  ])('is not reported for %s', (_label, conditions) => {
    expect(gated(...conditions)).toEqual([]);
  });

  it('is not reported when one choice is always open', () => {
    const list = [choice('a', 'end', { when: warned }), choice('b', 'end')];

    expect(paths(check(offering(list, extra)), 'no-open-choice')).toEqual([]);
  });

  it('warns when there are too many combinations to try', () => {
    const keywords = Array.from({ length: 20 }, (_, i) => `k${i}`);
    const list = keywords.map((keyword) =>
      choice(keyword, 'end', { when: { type: 'keyword', keyword } }),
    );
    // Always open, but only trying every combination would show it.
    list.push(choice('none', 'end', { when: not({ type: 'keyword', keyword: 'k0' }) }));

    const findings = check(offering(list, { keywords }), undefined, unplayed);
    expect(only(findings, 'open-choice-unverified')).toEqual([
      expect.objectContaining({ level: 'warning', location: { path: 'sections.start' } }),
    ]);
  });
});

describe('ways to an ending opened by a threshold', () => {
  const lose = { type: 'changeStat', stat: 'breath', by: -9 };
  const breathless = (initial: number) => ({
    stats: { breath: stat('breath', { initial, triggers: [{ atMost: 0, to: 'faint' }] }) },
  });
  /** `trap` only leads back to itself: the way out is the threshold. */
  const trapped = (trapExtra: Json, initial: number) =>
    book(
      {
        start: choices([choice('a', 'end'), choice('b', 'trap')]),
        trap: choices([choice('wait', 'trap')], trapExtra),
        faint: choices([
          choice('on', 'end', { effects: [{ type: 'setStat', stat: 'breath', value: 5 }] }),
        ]),
        end: ending('victory'),
      },
      breathless(initial),
    );

  it('counts for a section that changes the stat on entry', () => {
    const findings = check(trapped({ onEnter: [lose] }, 5));

    expect(paths(findings, 'no-way-to-ending')).toEqual([]);
  });

  it('counts from anywhere when the stat starts inside the range', () => {
    const findings = check(trapped({}, 0));

    expect(paths(findings, 'no-way-to-ending')).toEqual([]);
  });

  it('does not count for a section that cannot bring the stat there', () => {
    const findings = check(trapped({}, 5));

    expect(paths(findings, 'no-way-to-ending')).toEqual(['sections.trap']);
  });
});

describe('texts', () => {
  const story = book(sound());

  it('reports a key the story needs and a language does not have', () => {
    const rest = textsFor(story);
    delete rest['choice.go'];
    const findings = check(story, { it: textsFor(story), en: rest });

    expect(only(findings, 'missing-text-key')).toEqual([
      expect.objectContaining({
        location: { language: 'en', path: 'choice.go' },
        details: { usedAt: 'sections.start.choices.0.textKey' },
      }),
    ]);
  });

  it('asks for a text for everything the story names', () => {
    const everything = book(
      {
        start: {
          type: 'choices',
          body: [{ textKey: 'body.one' }],
          choices: [choice('go', 'fight', { lockedTextKey: 'locked.go' })],
        },
        fight: {
          type: 'combat',
          textKey: 'fight.text',
          enemy: { nameKey: 'enemy.dog', attack: 1, health: 2 },
          victory: { to: 'end' },
          defeat: { to: 'end' },
        },
        end: ending('victory'),
      },
      {
        stats: { skill: stat('skill') },
        items: lamp,
        descriptionKey: 'story.description',
        keywords: ['warned'],
        keywordNames: { warned: 'note.warned' },
        secrets: { map: { titleKey: 'secret.map' } },
        calendar,
        combat: { ...combatRules, healthStat: 'skill' },
      },
    );
    const missing = paths(check(everything, { it: {} }), 'missing-text-key');

    expect(missing.sort()).toEqual(Object.keys(textsFor(everything)).sort());
  });

  it('reports a text no part of the story uses', () => {
    const findings = check(story, {
      it: { ...textsFor(story), 'old.text': 'x' },
      en: { ...textsFor(story), 'old.text': 'x' },
    });

    expect(findings.map((found) => [found.code, found.location])).toEqual([
      ['unused-text-key', { language: 'en', path: 'old.text' }],
      ['unused-text-key', { language: 'it', path: 'old.text' }],
    ]);
  });

  it('reports languages with different sets of keys', () => {
    const findings = check(story, {
      it: { ...textsFor(story), 'old.text': 'x' },
      en: textsFor(story),
    });

    expect(only(findings, 'key-set-mismatch')).toEqual([
      expect.objectContaining({
        location: { language: 'en', path: 'old.text' },
        details: { presentIn: 'it' },
      }),
    ]);
  });

  it('reports a placeholder that no variable fills', () => {
    const findings = check(story, {
      it: { ...textsFor(story), 'choice.go': 'Vai, {hero}, {not a name} {}' },
    });

    expect(only(findings, 'undeclared-placeholder')).toEqual([
      expect.objectContaining({
        location: { language: 'it', path: 'choice.go' },
        details: { name: 'hero' },
      }),
    ]);
  });

  it('accepts the placeholder of a variable the reader is asked for', () => {
    const asking = book(
      {
        start: { type: 'input', textKey: 'ask', variable: 'hero', next: { to: 'end' } },
        end: ending('victory'),
      },
      { variables: { hero: {} } },
    );

    expect(check(asking, { it: { ...textsFor(asking), 'section.text': 'Ciao, {hero}' } })).toEqual(
      [],
    );
  });

  it('reports a variable the reader is never asked for', () => {
    const findings = check(book(sound(), { variables: { hero: {} } }));

    expect(findings).toEqual([
      expect.objectContaining({
        code: 'variable-never-set',
        level: 'error',
        location: { path: 'variables.hero' },
      }),
    ]);
  });
});

describe('blank texts', () => {
  const story = book(sound());

  it.each([
    ['empty', ''],
    ['only spaces', '  \t '],
    ['only line breaks and invisible characters', '\n\u200B\u00A0'],
  ])('are errors: %s', (_label, blank) => {
    const findings = check(story, {
      it: textsFor(story),
      en: { ...textsFor(story), 'choice.go': blank },
    });

    expect(findings).toEqual([
      expect.objectContaining({
        code: 'blank-text',
        level: 'error',
        location: { language: 'en', path: 'choice.go' },
      }),
    ]);
  });
});

describe('the names of the locale files', () => {
  const story = book(sound());
  const texts = textsFor(story);

  it.each(['pt_BR', 'it - Copy', 'english'])('must be language tags: not "%s"', (name) => {
    const findings = check(story, { it: texts, [name]: texts });

    expect(findings).toEqual([
      expect.objectContaining({
        code: 'invalid-language',
        level: 'error',
        location: { language: name, path: '' },
        details: { language: name },
      }),
    ]);
  });

  it('may name a region or a script', () => {
    expect(check(story, { it: texts, 'pt-BR': texts, 'zh-Hant-TW': texts })).toEqual([]);
  });

  it('are checked also when the story cannot be read', () => {
    const findings = check({ formatVersion: 1 }, { pt_BR: texts });

    expect(only(findings, 'invalid-language')).toHaveLength(1);
  });
});

describe('keys written twice', () => {
  it('are found wherever they are, with their path', () => {
    const text = '{"sections":{"a":{"choices":[{"id":1},{"id":2,"to":3,"id":4}]},"a":{}},"x":1}';

    expect(findDuplicateKeys(text)).toEqual(['sections.a.choices.1.id', 'sections.a']);
  });

  it('are compared as they read, not as they are written', () => {
    expect(findDuplicateKeys('{"ab": 1, "a\\u0062": 2}')).toEqual(['ab']);
  });

  it('are not confused with what strings and nested objects contain', () => {
    const text = JSON.stringify({
      a: '{"a": 1, "a": 2}',
      b: ['a', 'a', { a: ']}' }, { a: -1.5e3 }],
      c: { a: null, b: true },
      'd"': '\\',
    });

    expect(findDuplicateKeys(text)).toEqual([]);
  });
});

describe('impossible intervals', () => {
  const bad = { type: 'stat', stat: 'coins', atLeast: 5, atMost: 3 };
  const extra = { stats: { coins: stat('coins') }, calendar };

  it('are reported in conditions, however deep', () => {
    const story = book(
      {
        start: {
          type: 'choices',
          body: [{ textKey: 'b', when: { type: 'day', atLeast: 3, atMost: 2 } }],
          choices: [
            choice('a', 'end', { when: { type: 'all', of: [{ type: 'not', condition: bad }] } }),
            choice('b', 'end'),
          ],
        },
        end: ending('victory'),
      },
      extra,
    );

    expect(paths(check(story), 'impossible-interval').sort()).toEqual([
      'sections.start.body.0.when',
      'sections.start.choices.0.when.of.0.condition',
    ]);
  });

  it('are reported in stat thresholds', () => {
    const story = book(sound(), {
      stats: { coins: stat('coins', { triggers: [{ atLeast: 5, atMost: 3, to: 'end' }] }) },
    });

    expect(paths(check(story), 'impossible-interval')).toEqual(['stats.coins.triggers.0']);
  });

  it('accept a range of one value', () => {
    const list = [
      choice('a', 'end', { when: { type: 'stat', stat: 'coins', atLeast: 3, atMost: 3 } }),
      choice('b', 'end'),
    ];

    const three = { ...extra, stats: { coins: stat('coins', { initial: 3 }) } };

    expect(check(offering(list, three))).toEqual([]);
  });
});

describe('the targets of stat thresholds', () => {
  const set = (value: number) => ({ type: 'setStat', stat: 'breath', value });
  const gain = (by: number) => ({ type: 'changeStat', stat: 'breath', by });
  /** A book where breath at 2 or less sends the reader to `rest`. */
  const tired = (sections: Json, range: Json = { atMost: 2 }) =>
    book(
      {
        start: choices([choice('go', 'end'), choice('run', 'start', { effects: [gain(-1)] })]),
        end: ending('victory'),
        ...sections,
      },
      { stats: { breath: stat('breath', { triggers: [{ ...range, to: 'rest' }] }) } },
    );
  const rest = (list: unknown[], extra: Json = {}) => ({ rest: choices(list, extra) });
  const notRestoring = (story: Json) => only(check(story), 'trigger-not-restoring');
  const on = choice('on', 'start');

  it.each([
    ['the stat is set on entry', tired(rest([on], { onEnter: [set(5)] }))],
    ['enough is given on entry', tired(rest([on], { onEnter: [gain(3)] }))],
    ['every first action restores', tired(rest([{ ...on, effects: [set(3)] }]))],
    [
      'the section entered next restores',
      tired({
        ...rest([choice('on', 'bed')]),
        bed: choices([choice('up', 'start')], { onEnter: [set(8)] }),
      }),
    ],
    ['the target is an ending', tired({ rest: ending('victory') })],
    ['the range is left downwards', tired(rest([on], { onEnter: [set(0)] }), { atLeast: 10 })],
    [
      'a loss stopped at the minimum is followed by enough',
      tired(rest([on], { onEnter: [gain(-5), gain(3)] })),
    ],
    [
      'the reader can also stay, without restoring yet',
      tired(rest([choice('wait', 'rest'), { ...on, effects: [set(5)] }])),
    ],
  ])('are accepted when %s', (_label, story) => {
    expect(notRestoring(story)).toEqual([]);
  });

  it.each([
    ['nothing restores', tired(rest([on]))],
    ['too little is given: from 0 to 2', tired(rest([on], { onEnter: [gain(2)] }))],
    ['the stat is left on the lower edge', tired(rest([on], { onEnter: [set(2)] }))],
    [
      'the stat is left on the upper edge',
      tired(rest([on], { onEnter: [set(10)] }), { atLeast: 10 }),
    ],
    [
      'one of the choices does not restore',
      tired(rest([{ ...on, effects: [set(5)] }, choice('stay', 'start')])),
    ],
    [
      'one outcome of a check does not restore',
      tired({
        rest: {
          type: 'check',
          textKey: 't',
          check: { rule: 'roll-over', dice: d6(1), difficulty: 4 },
          success: { to: 'start', effects: [set(5)] },
          failure: { to: 'start' },
        },
      }),
    ],
    [
      'it only leads to an ending, which gives way to the threshold',
      tired(rest([choice('on', 'end')])),
    ],
  ])('are reported when %s', (_label, story) => {
    expect(notRestoring(story)).toEqual([
      expect.objectContaining({
        level: 'error',
        location: { path: 'stats.breath.triggers.0' },
        details: expect.objectContaining({ stat: 'breath', target: 'rest' }),
      }),
    ]);
  });

  it('are not also reported as not restoring when no value can be in their range', () => {
    const story = tired(rest([on]), { atLeast: 5, atMost: 3 });

    expect(notRestoring(story)).toEqual([]);
    expect(paths(check(story), 'impossible-interval')).toEqual(['stats.breath.triggers.0']);
  });

  it('are reported when they are combats, even if winning would restore', () => {
    const story = book(sound(), {
      stats: {
        breath: stat('breath', { triggers: [{ atMost: 2, to: 'guard' }] }),
      },
      combat: { ...combatRules, attackStat: 'breath', healthStat: 'breath' },
    });
    (story.sections as Json).guard = {
      type: 'combat',
      textKey: 't',
      enemy: { nameKey: 'enemy.dog', attack: 1, health: 2 },
      victory: { to: 'start', effects: [set(9)] },
      defeat: { to: 'end' },
    };

    expect(only(check(story), 'trigger-to-combat')).toEqual([
      expect.objectContaining({
        level: 'error',
        location: { path: 'stats.breath.triggers.0' },
        details: { stat: 'breath', target: 'guard' },
      }),
    ]);
    expect(notRestoring(story)).toEqual([]);
  });
});

describe('declarations nothing uses', () => {
  const declared = {
    stats: { luck: stat('luck') },
    items: lamp,
    keywords: ['warned'],
    secrets: { map: { titleKey: 'secret.map' } },
    endings: { victory: { titleKey: 'ending.victory' }, flight: { titleKey: 'ending.flight' } },
  };

  it('are warnings, one for each', () => {
    const findings = check(book(sound(), declared));

    expect(findings.every((found) => found.level === 'warning')).toBe(true);
    expect(findings.map((found) => [found.code, found.details.kind, found.details.name])).toEqual([
      ['unused-declaration', 'stat', 'luck'],
      ['unused-declaration', 'item', 'lamp'],
      ['unused-declaration', 'keyword', 'warned'],
      ['unused-declaration', 'ending', 'flight'],
      ['unused-declaration', 'secret', 'map'],
    ]);
  });

  it('are not reported for a stat that only has a threshold', () => {
    const story = book(sound(), {
      stats: { breath: stat('breath', { triggers: [{ atMost: 0, to: 'end' }] }) },
    });

    expect(check(story)).toEqual([]);
  });

  it('are not reported once conditions, effects or endings use them', () => {
    const story = book(
      {
        start: choices([
          choice('a', 'end', {
            effects: [
              { type: 'changeStat', stat: 'luck', by: 1 },
              { type: 'addItem', item: 'lamp' },
              { type: 'discoverSecret', secret: 'map' },
            ],
          }),
          choice('b', 'run', { when: { type: 'keyword', keyword: 'warned' } }),
          choice('c', 'end'),
          choice('d', 'start', { effects: [{ type: 'addKeyword', keyword: 'warned' }] }),
        ]),
        run: ending('flight'),
        end: ending('victory'),
      },
      declared,
    );

    expect(check(story)).toEqual([]);
  });
});
