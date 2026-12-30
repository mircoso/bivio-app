/** Games written by the author and games played at random, and what the two have exercised. */
import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine';
import { parseStory } from '../parse';
import { calendar, choice, choices, combatRules, d6, ending, rawStory } from '../testing/story';
import { reviewStory } from './index';

const stats = {
  health: { nameKey: 'stat.health', initial: 4, max: 4 },
  skill: { nameKey: 'stat.skill', initial: 7 },
  tired: {
    nameKey: 'stat.tired',
    initial: 1,
    triggers: [{ atMost: 0, to: 'faint' }],
  },
};

const sections = {
  start: {
    type: 'input',
    textKey: 'section.text',
    variable: 'who',
    next: { to: 'hall' },
  },
  hall: choices([
    choice('train', 'trial'),
    choice('fight', 'beast'),
    choice('nap', 'hall', { effects: [{ type: 'setStat', stat: 'tired', value: 0 }] }),
    choice('secret', 'won', { when: { type: 'secretDiscovered', secret: 'map' } }),
    choice('again', 'won', { when: { type: 'endingReached', ending: 'defeat' } }),
  ]),
  trial: {
    type: 'check',
    textKey: 'section.text',
    check: { rule: 'roll-under', dice: d6(2), stat: 'skill' },
    success: { to: 'won', effects: [{ type: 'discoverSecret', secret: 'map' }] },
    failure: { to: 'hall' },
  },
  beast: {
    type: 'combat',
    textKey: 'section.text',
    enemy: { nameKey: 'enemy.beast', attack: 7, health: 4 },
    victory: { to: 'won' },
    defeat: { to: 'lost' },
    flee: { to: 'hall' },
  },
  faint: choices([choice('wake', 'hall')], {
    onEnter: [{ type: 'setStat', stat: 'tired', value: 1 }],
  }),
  won: ending('victory'),
  lost: ending('defeat'),
};

const story = () =>
  rawStory(sections, {
    stats,
    calendar,
    combat: combatRules,
    variables: { who: { maxLength: 10 } },
    secrets: { map: { titleKey: 'secret.map' } },
    items: {},
    keywords: [],
  });

const texts = Object.fromEntries(
  [
    'story.title',
    'section.text',
    'choice.train',
    'choice.fight',
    'choice.nap',
    'choice.secret',
    'choice.again',
    'choice.wake',
    'stat.health',
    'stat.skill',
    'stat.tired',
    'enemy.beast',
    'secret.map',
    'ending.victory',
    'ending.defeat',
    'slot.morning',
    'slot.afternoon',
    'slot.evening',
  ].map((key) => [key, key]),
);

interface Walk {
  name?: string;
  seed?: number;
  endings?: string[];
  secrets?: string[];
  actions: string[];
  reach: { ending: string } | { section: string };
}

const review = (walks: unknown, options = {}) =>
  reviewStory({ story: story(), locales: { it: texts }, walkthroughs: walks }, options);

const walk = (...walkthroughs: Walk[]) =>
  review({ walkthroughs: walkthroughs.map((one, i) => ({ name: `w${i}`, ...one })) });

const failures = (walks: Walk) =>
  walk(walks)
    .findings.filter((found) => found.code === 'walkthrough-failed')
    .map((found) => found.details);

const won = { ending: 'victory' };

describe('a walkthrough', () => {
  it('that reaches what it says passes', () => {
    const { findings, report } = walk({
      actions: ['answer:Ada', 'train', 'roll:success'],
      reach: won,
    });

    expect(findings.filter((found) => found.level === 'error')).toEqual([]);
    expect(report?.walkthroughs).toEqual({ passed: 1, total: 1 });
  });

  it.each<[string, Walk]>([
    [
      'a forced failure',
      { actions: ['answer:A', 'train', 'roll:failure'], reach: { section: 'hall' } },
    ],
    ['rounds won', { actions: ['answer:A', 'fight', 'attack:win', 'attack:win'], reach: won }],
    [
      'rounds lost',
      { actions: ['answer:A', 'fight', 'attack:lose', 'attack:lose'], reach: { ending: 'defeat' } },
    ],
    ['a flight', { actions: ['answer:A', 'fight', 'flee'], reach: { section: 'hall' } }],
    [
      'a threshold followed',
      { actions: ['answer:A', 'nap', 'continue', 'wake'], reach: { section: 'hall' } },
    ],
    ['what earlier games found', { secrets: ['map'], actions: ['answer:A', 'secret'], reach: won }],
    [
      'the endings earlier games reached',
      { endings: ['defeat'], actions: ['answer:A', 'again'], reach: won },
    ],
  ])('may take %s', (_label, one) => {
    expect(failures(one)).toEqual([]);
  });

  it('throws the dice of its seed when it asks for no outcome', () => {
    const engine = createEngine(parseStory(story()));
    const played = engine.replay({ seed: 9 }, [
      { type: 'answer', value: 'A' },
      { type: 'choose', choice: 'train' },
      { type: 'roll' },
    ]);

    expect(
      failures({
        seed: 9,
        actions: ['answer:A', 'train', 'roll'],
        reach: { section: played.sectionId },
      }),
    ).toEqual([]);
  });

  it.each<[string, Walk, Record<string, string>]>([
    [
      'a locked choice',
      { actions: ['answer:A', 'secret'], reach: won },
      { problem: 'not-possible', step: '2', action: 'secret', section: 'hall' },
    ],
    [
      'an action of another kind of section',
      { actions: ['answer:A', 'attack'], reach: won },
      { problem: 'not-possible', step: '2', action: 'attack', section: 'hall' },
    ],
    [
      'an action after the end',
      { actions: ['answer:A', 'train', 'roll:success', 'train'], reach: won },
      { problem: 'not-possible', step: '4', action: 'train', section: 'won' },
    ],
    [
      'a word that is no action',
      { actions: ['answer:A', 'train', 'roll:never'], reach: won },
      { problem: 'not-possible', step: '3', action: 'roll:never', section: 'trial' },
    ],
    [
      'an ending it does not reach',
      { actions: ['answer:A'], reach: won },
      { problem: 'wrong-end', section: 'hall' },
    ],
    [
      'a section it does not stop in',
      { actions: ['answer:A', 'fight'], reach: { section: 'hall' } },
      { problem: 'wrong-end', section: 'beast' },
    ],
  ])('fails on %s, saying where', (_label, one, details) => {
    expect(failures(one)).toEqual([{ name: 'w0', ...details }]);
  });

  it('fails on an outcome the dice cannot give', () => {
    const giant = rawStory(
      {
        start: {
          type: 'combat',
          textKey: 'section.text',
          enemy: { nameKey: 'enemy.beast', attack: 40, health: 1 },
          victory: { to: 'won' },
          defeat: { to: 'won' },
        },
        won: ending('victory'),
      },
      { combat: combatRules },
    );
    const walkthroughs = [{ name: 'w0', actions: ['attack:win'], reach: won }];

    const { findings } = reviewStory({
      story: giant,
      locales: {},
      walkthroughs: { walkthroughs },
    });

    expect(
      findings.filter((found) => found.code === 'walkthrough-failed').map((f) => f.details),
    ).toEqual([
      { name: 'w0', problem: 'impossible', step: '1', action: 'attack:win', section: 'start' },
    ]);
  });

  it.each<[string, Walk]>([
    ['an ending', { actions: [], reach: { ending: 'glory' } }],
    ['a section', { actions: [], reach: { section: 'attic' } }],
    ['a secret', { secrets: ['gold'], actions: [], reach: won }],
    ['an earlier ending', { endings: ['glory'], actions: [], reach: won }],
  ])('fails when it names %s the story does not have', (_label, one) => {
    expect(failures(one)).toEqual([expect.objectContaining({ problem: 'unknown-name' })]);
  });

  it.each([
    ['not an object', []],
    ['without the list', {}],
    [
      'with a walkthrough that says nothing to reach',
      { walkthroughs: [{ name: 'a', actions: [] }] },
    ],
    ['with an unknown field', { walkthroughs: [{ name: 'a', actions: [], reach: won, dice: 6 }] }],
  ])('file is refused when %s', (_label, document) => {
    expect(review(document).findings).toContainEqual(
      expect.objectContaining({
        code: 'invalid-walkthroughs',
        level: 'error',
        location: expect.objectContaining({ file: 'walkthroughs.json' }),
      }),
    );
  });
});

describe('what a review reports of its own work', () => {
  it('the states explored, and whether they were all', () => {
    const { report } = review(undefined);

    expect(report).toMatchObject({ complete: true, maxStates: 1_000_000 });
    expect(report?.states).toBeGreaterThan(5);
    // Nothing was played: there is no coverage to speak of.
    expect(report?.coverage).toBeNull();
    expect(report?.random).toBeNull();
  });

  it('what walkthroughs exercise', () => {
    const { report } = walk({ actions: ['answer:A', 'train', 'roll:success'], reach: won });

    expect(report?.coverage).toEqual({
      sections: { done: 4, total: 7 },
      choices: { done: 1, total: 6 },
      endings: { done: 1, total: 2 },
    });
  });

  it('plays at random when the exploration cannot be complete, always the same way', () => {
    const first = review(undefined, { maxStates: 3 });

    expect(first.report).toMatchObject({ complete: false, random: { games: 1000, seed: 1 } });
    expect(first.report?.coverage).toEqual({
      sections: { done: 7, total: 7 },
      choices: { done: 6, total: 6 },
      endings: { done: 2, total: 2 },
    });
    expect(first.findings).toContainEqual(
      expect.objectContaining({ code: 'exploration-incomplete' }),
    );
    expect(review(undefined, { maxStates: 3 })).toEqual(first);
  });

  it('plays as many games as asked, from the seed asked', () => {
    const { report } = review(undefined, { randomGames: 1, seed: 5 });

    expect(report?.random).toEqual({ games: 1, seed: 5 });
    expect(report?.coverage?.endings.done).toBeLessThanOrEqual(1);
  });

  it('a dead end met at random, however little could be explored', () => {
    const trap = rawStory(
      {
        start: choices([choice('go', 'pit'), choice('leave', 'won')]),
        pit: choices([choice('climb', 'won', { when: { type: 'keyword', keyword: 'warned' } })]),
        won: ending('victory'),
      },
      { stats: {}, items: {} },
    );
    const { findings } = reviewStory(
      { story: trap, locales: {} },
      { maxStates: 1, randomGames: 50 },
    );

    expect(findings).toContainEqual(
      expect.objectContaining({
        code: 'soft-lock',
        location: { path: 'sections.pit' },
        details: { actions: 'go', memory: 'a game played at random' },
      }),
    );
  });
});
