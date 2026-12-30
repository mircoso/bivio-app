/** What only playing the book can tell: the checks that follow the conditions. */
import { describe, expect, it } from 'vitest';
import { calendar, choice, choices, combatRules, d6, ending } from '../testing/story';
import type { CheckFinding } from './findings';
import { checkStory, type CheckOptions } from './index';

type Json = Record<string, unknown>;

function book(sections: Json, extra: Json = {}): Json {
  return {
    formatVersion: 1,
    id: 'sample',
    baseLanguage: 'it',
    titleKey: 'story.title',
    start: 'start',
    endings: { victory: { titleKey: 'ending.victory' }, flight: { titleKey: 'ending.flight' } },
    sections: { away: ending('flight'), ...sections },
    ...extra,
  };
}

/** The findings about the way the book plays; texts are left to the other tests. */
function play(story: Json, options?: CheckOptions): CheckFinding[] {
  return checkStory({ story, locales: {} }, options).filter((found) =>
    [
      'section-never-entered',
      'choice-never-available',
      'soft-lock',
      'exploration-incomplete',
    ].includes(found.code),
  );
}

const found = (findings: CheckFinding[]) =>
  findings.map(({ code, location }) => `${code} ${location.path}`).sort();

/** `start` can always leave, or try the given choice towards `vault`. */
const gated = (when: unknown, extra: Json = {}, sections: Json = {}) =>
  book(
    {
      start: choices([choice('open', 'vault', { when }), choice('leave', 'away')]),
      vault: ending('victory'),
      ...sections,
    },
    extra,
  );

const stat = (initial: number, extra: Json = {}) => ({ nameKey: 'stat.x', initial, ...extra });
const lamp = { lamp: { nameKey: 'item.lamp' } };
const has = (item: string) => ({ type: 'item', item });
const keyword = (name: string) => ({ type: 'keyword', keyword: name });
const not = (condition: unknown) => ({ type: 'not', condition });
const atLeast = (name: string, value: number) => ({ type: 'stat', stat: name, atLeast: value });
const add = (name: string, by: number) => ({ type: 'changeStat', stat: name, by });
const set = (name: string, value: number) => ({ type: 'setStat', stat: name, value });

const NEVER = [
  'choice-never-available sections.start.choices.0',
  'section-never-entered sections.vault',
];

describe('a condition that can never hold', () => {
  it.each([
    ['an item nothing gives', gated(has('lamp'), { items: lamp })],
    [
      'an item that can only be taken away',
      gated(
        has('lamp'),
        { items: lamp },
        {
          start: choices([
            choice('open', 'vault', { when: has('lamp') }),
            choice('leave', 'away', { effects: [{ type: 'removeItem', item: 'lamp' }] }),
          ]),
        },
      ),
    ],
    ['a keyword nothing adds', gated(keyword('k'), { keywords: ['k'] })],
    [
      'a secret nothing reveals',
      gated({ type: 'secretDiscovered', secret: 'map' }, { secrets: { map: { titleKey: 's' } } }),
    ],
    ['a stat beyond its maximum', gated(atLeast('x', 11), { stats: { x: stat(5, { max: 10 }) } })],
    ['more endings than there are', gated({ type: 'endingsReached', atLeast: 3 })],
    [
      'a keyword both held and missing',
      gated({ type: 'all', of: [keyword('k'), not(keyword('k'))] }, { keywords: ['k'] }),
    ],
  ])('is reported with what it keeps shut: %s', (_label, story) => {
    expect(found(play(story))).toEqual(NEVER);
  });

  it('is an error', () => {
    const findings = play(gated(keyword('k'), { keywords: ['k'] }));

    expect(findings.map((finding) => finding.level)).toEqual(['error', 'error']);
  });

  it('does not repeat what the links already show', () => {
    const story = book({ start: choices([choice('leave', 'away')]), lost: ending('victory') });

    expect(found(play(story))).toEqual([]);
  });
});

describe('a state no ending can be reached from', () => {
  it('is reported for a room that only leads back to itself', () => {
    const story = book(
      {
        start: choices([choice('in', 'room'), choice('leave', 'away')]),
        room: choices([choice('wait', 'room'), choice('out', 'away', { when: keyword('k') })]),
      },
      { keywords: ['k'] },
    );

    const findings = play(story);

    expect(found(findings)).toEqual([
      'choice-never-available sections.room.choices.1',
      'soft-lock sections.room',
    ]);
    expect(findings.find((finding) => finding.code === 'soft-lock')?.details).toEqual({
      actions: 'in',
      memory: 'a first game',
    });
  });

  it('is reported when every choice is locked at once', () => {
    const open = { when: atLeast('x', 1) };
    const story = book(
      {
        start: choices([choice('in', 'shop'), choice('leave', 'away')]),
        shop: choices([
          choice('pay', 'shop', { ...open, effects: [add('x', -1)] }),
          choice('out', 'away', open),
        ]),
      },
      { stats: { x: stat(2) } },
    );

    const findings = play(story);

    expect(found(findings)).toEqual(['soft-lock sections.shop']);
    expect(findings[0]?.details.actions).toBe('in > pay > pay');
  });

  it('is reported when two thresholds send the reader back and forth for ever', () => {
    const story = book(
      {
        start: choices([choice('go', 'away', { effects: [set('a', 0)] })]),
        'rest-a': choices([choice('on', 'away')], { onEnter: [set('a', 5), set('b', 0)] }),
        'rest-b': choices([choice('on', 'away')], { onEnter: [set('b', 5), set('a', 0)] }),
      },
      {
        stats: {
          a: stat(5, { triggers: [{ atMost: 0, to: 'rest-a' }] }),
          b: stat(5, { triggers: [{ atMost: 0, to: 'rest-b' }] }),
        },
      },
    );

    expect(found(play(story))).toContain('soft-lock sections.rest-b');
  });

  it('is not reported while a lucky roll can still lead out', () => {
    const story = book(
      {
        start: {
          type: 'check',
          textKey: 't',
          check: { rule: 'roll-over', dice: d6(2), difficulty: 12 },
          success: { to: 'away' },
          failure: { to: 'start' },
        },
      },
      {},
    );

    expect(play(story)).toEqual([]);
  });
});

describe('dice', () => {
  const check = (rule: Json) =>
    book({
      start: {
        type: 'check',
        textKey: 't',
        check: rule,
        success: { to: 'vault' },
        failure: { to: 'away' },
      },
      vault: ending('victory'),
    });

  it.each([
    ['roll-under', { rule: 'roll-under', dice: d6(2), stat: 'x' }, 2, 1],
    [
      'roll-under with a modifier',
      { rule: 'roll-under', dice: d6(2), stat: 'x', modifier: -1 },
      1,
      0,
    ],
    ['roll-over', { rule: 'roll-over', dice: d6(2), difficulty: 12 }, 0, 0],
    ['roll-over with a stat', { rule: 'roll-over', dice: d6(1), difficulty: 8, stat: 'x' }, 2, 1],
  ])('take the success of %s only when some roll gives it', (_label, rule, enough, short) => {
    const withStat = (value: number) => ({
      ...check(rule),
      ...('stat' in rule && { stats: { x: stat(value) } }),
    });

    expect(play(withStat(enough))).toEqual([]);
    if ('stat' in rule) {
      expect(found(play(withStat(short)))).toEqual(['section-never-entered sections.vault']);
    }
  });

  const fight = (attack: number, extra: Json = {}) =>
    book(
      {
        start: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 'e', attack, health: 4 },
          victory: { to: 'vault' },
          defeat: { to: 'away' },
        },
        vault: ending('victory'),
      },
      { stats: { health: stat(4), skill: stat(5) }, combat: combatRules, ...extra },
    );

  it('can give a combat either way', () => {
    expect(play(fight(5))).toEqual([]);
  });

  it('cannot win a combat against an enemy it never hits', () => {
    expect(found(play(fight(15)))).toEqual(['section-never-entered sections.vault']);
  });

  it('cannot lose a combat against an enemy that never hits', () => {
    expect(found(play(fight(-5)))).toEqual(['section-never-entered sections.away']);
  });

  it('tries the round nobody wins', () => {
    // Already at the minimum of health: any round that does not end the enemy is a defeat, and
    // this enemy never hits, so only a tie can lose.
    const story = fight(0, {
      stats: { health: stat(0), skill: stat(5) },
      combat: { ...combatRules, dice: d6(1), damageToEnemy: 4 },
    });

    expect(play(story)).toEqual([]);
  });
});

describe('time', () => {
  const clock = (when: unknown) =>
    book(
      {
        start: choices([
          choice('wait', 'start', { effects: [{ type: 'advanceTime' }] }),
          choice('meet', 'vault', { when }),
          choice('leave', 'away'),
        ]),
        vault: ending('victory'),
      },
      { calendar },
    );
  const slot = (name: string) => ({ type: 'timeSlot', slot: name });
  const day = (bounds: Json) => ({ type: 'day', ...bounds });

  it.each([
    ['a time slot of a later day', { type: 'all', of: [day({ atLeast: 3 }), slot('morning')] }],
    ['one moment only', { type: 'all', of: [day({ atLeast: 2, atMost: 2 }), slot('evening')] }],
    [
      'a slot after the days that count',
      { type: 'all', of: [day({ atLeast: 2 }), slot('evening')] },
    ],
  ])('lets the reader wait for %s', (_label, when) => {
    expect(play(clock(when), { maxStates: 100 })).toEqual([]);
  });

  it('knows that a moment never comes', () => {
    const never = { type: 'all', of: [slot('evening'), slot('morning')] };

    expect(found(play(clock(never)))).toEqual(NEVER.map((line) => line.replace('.0', '.1')));
  });
});

describe('what an earlier game leaves', () => {
  it.each([
    ['an ending reached', { type: 'endingReached', ending: 'flight' }],
    ['the last ending', { type: 'lastEnding', ending: 'flight' }],
    ['the number of endings', { type: 'endingsReached', atLeast: 1 }],
  ])('is taken into account: %s', (_label, when) => {
    expect(play(gated(when))).toEqual([]);
  });

  it('adds up over several games', () => {
    const story = book(
      {
        start: choices([
          choice('open', 'vault', { when: { type: 'endingsReached', atLeast: 2 } }),
          choice('leave', 'away'),
          choice('stay', 'home'),
        ]),
        home: ending('home'),
        vault: ending('victory'),
      },
      {
        endings: {
          victory: { titleKey: 'v' },
          flight: { titleKey: 'f' },
          home: { titleKey: 'h' },
        },
      },
    );

    expect(play(story)).toEqual([]);
  });

  it.each(['flight', 'home'])('tells apart which ending was last: %s', (last) => {
    const when = {
      type: 'all',
      of: [
        { type: 'endingsReached', atLeast: 2 },
        { type: 'endingReached', ending: 'flight' },
        { type: 'lastEnding', ending: last },
      ],
    };
    const story = book(
      {
        start: choices([
          choice('open', 'vault', { when }),
          choice('leave', 'away'),
          choice('stay', 'home'),
        ]),
        home: ending('home'),
        vault: ending('victory'),
      },
      {
        endings: { victory: { titleKey: 'v' }, flight: { titleKey: 'f' }, home: { titleKey: 'h' } },
      },
    );

    expect(play(story)).toEqual([]);
  });

  it('includes a secret found in a game that was then abandoned', () => {
    const revealed = { type: 'secretDiscovered', secret: 'map' };
    const story = gated(
      revealed,
      { secrets: { map: { titleKey: 's' } } },
      {
        start: choices([
          choice('open', 'vault', { when: revealed }),
          choice('leave', 'away'),
          choice('dig', 'pit'),
        ]),
        pit: choices([choice('stay', 'pit'), choice('out', 'away', { when: not(revealed) })], {
          onEnter: [{ type: 'discoverSecret', secret: 'map' }],
        }),
      },
    );

    // The pit is a soft lock, but what was found in it stays: the vault opens in another game.
    expect(found(play(story))).toEqual([
      'choice-never-available sections.pit.choices.1',
      'soft-lock sections.pit',
    ]);
  });
});

// Thousands of states are explored: more than the default allows on a busy machine.
describe('the limit of the exploration', { timeout: 60_000 }, () => {
  /** Coins go up and down without bound, so the states never end. */
  const purse = (sections: Json = {}) =>
    book(
      {
        start: choices([
          choice('earn', 'start', { effects: [add('coins', 1)] }),
          choice('spend', 'start', { effects: [add('coins', -1)] }),
          choice('buy', 'vault', { when: atLeast('coins', 1000) }),
          choice('leave', 'away'),
          choice('in', 'room'),
        ]),
        room: choices([choice('wait', 'room'), choice('out', 'away', { when: keyword('k') })]),
        vault: ending('victory'),
        ...sections,
      },
      { stats: { coins: stat(0) }, keywords: ['k'] },
    );

  it('is reported as an incomplete result, without errors it could not prove', () => {
    const findings = play(purse({ room: ending('victory') }), { maxStates: 200 });

    expect(findings).toEqual([
      {
        code: 'exploration-incomplete',
        level: 'warning',
        location: { path: '' },
        details: { states: '200' },
      },
    ]);
  });

  it('keeps the soft locks it has proven', () => {
    expect(found(play(purse(), { maxStates: 200 }))).toEqual([
      'exploration-incomplete ',
      'soft-lock sections.room',
    ]);
  });

  it.each([
    [
      'a number that only grows',
      book(
        {
          start: choices([
            choice('wait', 'start', { effects: [add('x', 1)] }),
            choice('go', 'away', { when: atLeast('x', 3) }),
          ]),
        },
        { stats: { x: stat(0) } },
      ),
    ],
    [
      'items that are only gathered',
      book(
        {
          start: choices([
            choice('take', 'start', { effects: [{ type: 'addItem', item: 'lamp' }] }),
            choice('go', 'away', { when: { type: 'item', item: 'lamp', atLeast: 3 } }),
          ]),
        },
        { items: lamp },
      ),
    ],
    [
      'days that pass',
      book(
        {
          start: choices([
            choice('wait', 'start', { effects: [{ type: 'advanceTime' }] }),
            choice('go', 'away', { when: { type: 'day', atLeast: 3 } }),
          ]),
        },
        { calendar },
      ),
    ],
    [
      'numbers nothing looks at',
      book(
        {
          start: choices([
            choice('lose', 'start', { effects: [add('x', -1)] }),
            choice('win', 'start', { effects: [add('x', 1)] }),
            choice('go', 'away'),
          ]),
        },
        { stats: { x: stat(0, { min: -1000000 }) } },
      ),
    ],
    [
      'what only the text looks at',
      book(
        {
          start: {
            type: 'choices',
            body: [{ textKey: 't', when: { type: 'stat', stat: 'x', atLeast: 1 } }],
            choices: [
              choice('lose', 'start', { effects: [add('x', -1)] }),
              choice('win', 'start', { effects: [add('x', 1)] }),
              choice('go', 'away'),
            ],
          },
        },
        { stats: { x: stat(0, { min: -1000000 }) } },
      ),
    ],
  ])('is not reached by %s', (_label, story) => {
    expect(play(story, { maxStates: 100 })).toEqual([]);
  });
});

describe('states that look alike', () => {
  it('are kept apart while their thresholds have served different sections', () => {
    // Entered by choice, `bell` sends the reader away; entered again at the end of the chain of
    // thresholds, it does not. Only then is its choice open to take.
    const atZero = (to: string) => ({ atMost: 0, to });
    const story = book(
      {
        start: choices([
          choice('strike', 'bell', { effects: [set('x', 0)] }),
          choice('leave', 'away'),
        ]),
        hush: choices([choice('on', 'away')]),
        bell: choices([choice('gem', 'vault', { effects: [set('x', 1)] })]),
        vault: ending('victory'),
      },
      { stats: { x: stat(1, { triggers: [atZero('hush'), atZero('bell')] }) } },
    );

    // `hush` is only ever passed through, so its own choice is rightly reported; `gem` is not.
    expect(found(play(story))).toEqual(['choice-never-available sections.hush.choices.0']);
  });
});

describe('a search stopped at its limit', () => {
  it('does not take what it has not looked at for a place without a way out', () => {
    const story = book({
      start: choices([choice('go', 'next')]),
      next: choices([choice('on', 'end')]),
      end: ending('victory'),
      away: choices([choice('back', 'end')]),
    });

    expect(play(story, { maxStates: 1 }).map(({ code }) => code)).toEqual([
      'exploration-incomplete',
    ]);
  });
});
