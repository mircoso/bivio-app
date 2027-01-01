/**
 * What the links and the conditions alone make one fear, against what playing the whole book shows:
 * once every state has been looked at, only what some game meets is reported.
 */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { collector } from '../testing/collector';
import { plainSearch } from '../testing/plain-search';
import { randomStoryWithNumbers } from '../testing/random-story';
import { calendar, choice, choices, combatRules, ending, rawStory } from '../testing/story';
import type { TextCondition } from './abstraction';
import { explore, lookForTexts } from './explore';
import { graphFindings } from './graph';
import { reviewStory, type CheckOptions } from './index';

type Json = Record<string, unknown>;

/** The books here have no texts, and declare more than they use. */
const ASIDE = ['missing-text-key', 'unused-text-key', 'unused-declaration', 'variable-never-set'];
const found = (raw: Json, options: CheckOptions = {}) =>
  reviewStory({ story: raw, locales: { it: {} } }, options)
    .findings.filter(({ code }) => !ASIDE.includes(code))
    .map(({ level, code, location }) => `${level} ${code} ${location.path}`);

const won = ending('victory');
const lost = ending('defeat');
const wait = (slots: number) => ({ effects: [{ type: 'advanceTime', slots }] });
const onDay = (day: number) => ({ when: { type: 'day', atLeast: day, atMost: day } });
const has = (keyword: string) => ({ type: 'keyword', keyword });
const not = (condition: Json) => ({ type: 'not', condition });
const add = (keyword: string) => ({ type: 'addKeyword', keyword });
const addStat = (stat: string, by: number) => ({ type: 'changeStat', stat, by });
const CUT = { maxStates: 1, randomGames: 0 };

describe('a page whose choices could all be locked', () => {
  /** The page opens on the third day or on the seventh, and its choices are for those two. */
  const days = (...chosen: number[]) =>
    rawStory(
      {
        start: choices([choice('soon', 'page', wait(6)), choice('late', 'page', wait(18))]),
        page: choices(chosen.map((day) => choice(`day-${day}`, 'won', onDay(day)))),
        won,
      },
      { calendar },
    );

  it('is not reported when no game finds them so', () => {
    expect(found(days(3, 7))).toEqual([]);
  });

  it('is still reported when a game does', () => {
    expect(found(days(3))).toEqual([
      'error no-open-choice sections.page',
      'error soft-lock sections.page',
    ]);
  });

  it('is reported when not every state was looked at', () => {
    expect(found(days(3, 7), CUT)).toContain('error no-open-choice sections.page');
  });

  const names = Array.from({ length: 17 }, (_, i) => `k${i}`);
  /** Too many conditions to try them all together: one choice is there without the last keyword. */
  const many = (...first: string[]) =>
    rawStory(
      {
        start: choices([
          choice('go', 'page', { effects: names.slice(0, 2).map(add) }),
          ...first.map((name) => choice(name, 'page', { effects: [add(name)] })),
        ]),
        page: choices([
          choice('all', 'won', { when: { type: 'all', of: names.map(has) } }),
          choice('less', 'won', { when: not(has('k16')) }),
        ]),
        won,
      },
      { keywords: names },
    );

  it('needs no more checking when no game finds them so', () => {
    expect(found(many(), { randomGames: 0 })).toEqual([
      'error choice-never-available sections.page.choices.0',
    ]);
    expect(found(many(), CUT)).toContain('warning open-choice-unverified sections.page');
  });

  it('is an error when there were too many conditions to try and a game does', () => {
    expect(found(many('k16'))).toContain('error no-open-choice sections.page');
    expect(found(many('k16'))).not.toContain('warning open-choice-unverified sections.page');
  });
});

describe('a page from which no ending seems to be reached', () => {
  const low = (to: string) => ({ atMost: 0, to });
  const stats = (health: Json[], money: Json[]) => ({
    stats: {
      health: { nameKey: 't', initial: 2, max: 2, triggers: health },
      money: { nameKey: 't', initial: 2, max: 2, triggers: money },
    },
  });

  it('may be left by a threshold that comes due on arriving there', () => {
    const story = rawStory(
      {
        start: choices([choice('fall', 'pit', { effects: [addStat('health', -2)] })]),
        pit: choices([choice('wait', 'pit')]),
        lost,
      },
      stats([low('lost')], []),
    );
    expect(graphFindings(parseStory(story))).toEqual([]);
  });

  it('may be left by a second threshold, when it is the target of one due with it', () => {
    const effects = [addStat('health', -2), addStat('money', -2)];
    const story = rawStory(
      {
        start: choices([choice('fall', 'on', { effects })]),
        on: choices([choice('end', 'lost')]),
        ward: choices([choice('rest', 'ward')], {
          onEnter: [{ type: 'setStat', stat: 'health', value: 2 }],
        }),
        lost,
      },
      stats([low('ward')], [low('lost')]),
    );
    expect(graphFindings(parseStory(story))).toEqual([]);
  });

  it('may be left by a threshold of time, when it is the target of one due with it', () => {
    const effects = [addStat('health', -2), { type: 'advanceTime', slots: 3 }];
    const story = rawStory(
      {
        start: choices([choice('fall', 'on', { effects })]),
        on: choices([choice('end', 'lost')]),
        ward: choices([choice('rest', 'ward')], {
          onEnter: [{ type: 'setStat', stat: 'health', value: 2 }],
        }),
        lost,
      },
      {
        ...stats([low('ward')], []),
        calendar: { ...calendar, triggers: [{ id: 'late', atLeast: { day: 2 }, to: 'lost' }] },
      },
    );
    expect(graphFindings(parseStory(story))).toEqual([]);
    expect(found(story, CUT).join()).not.toContain('no-way-to-ending');
  });

  it('may be left by the threshold that a lost fight has put off', () => {
    const raw = rawStory(
      {
        start: {
          type: 'combat',
          textKey: 't',
          enemy: { nameKey: 't', attack: 9, health: 9 },
          victory: { to: 'won' },
          defeat: { to: 'ditch' },
        },
        ditch: choices([choice('crawl', 'road')]),
        road: choices([choice('crawl', 'road')]),
        won,
        lost,
      },
      {
        combat: combatRules,
        stats: {
          health: { nameKey: 't', initial: 2, max: 2, triggers: [low('lost')] },
          skill: { nameKey: 't', initial: 7 },
        },
      },
    );
    expect(graphFindings(parseStory(raw))).toEqual([]);
  });

  it('is never wrongly reported in random stories', () => {
    let compared = 0;
    for (let seed = 300_001; seed <= 312_000; seed += 1) {
      const story = parseStory(randomStoryWithNumbers(seed, seed % 2 === 0));
      const reported = graphFindings(story).flatMap(({ code, location }) =>
        code === 'no-way-to-ending' ? [location.path.slice('sections.'.length)] : [],
      );
      const whole = reported.length > 0 ? plainSearch(story, 20_000) : null;
      for (const name of reported) {
        if (whole?.entered.has(name)) {
          expect(whole.ends, `seed ${seed}`).not.toContain(name);
          compared += 1;
        }
      }
    }
    expect(compared).toBeGreaterThan(50);
  }, 600_000);

  /** From the yard only the gate leads out, and it opens with what nobody can have there. */
  const yard = (key: Json[]) =>
    rawStory(
      {
        start: choices([choice('in', 'yard', { effects: key }), choice('out', 'won')]),
        yard: choices([choice('wait', 'well')]),
        well: choices([choice('back', 'yard')]),
        won,
      },
      { keywords: ['warned'] },
    );

  it('is reported once, by what is surest', () => {
    const errors = ['error no-way-to-ending sections.yard', 'error no-way-to-ending sections.well'];
    expect(found(yard([]))).toEqual(errors);
    expect(found(yard([]), CUT).filter((line) => line.startsWith('error'))).toEqual(errors);
  });

  it('is said never to be entered, when that is what playing shows', () => {
    const raw = yard([]);
    const { start } = raw.sections as { start: { choices: Json[] } };
    Object.assign(start.choices[0] as Json, { when: has('warned') });
    expect(found(raw)).toEqual([
      'error choice-never-available sections.start.choices.0',
      'error section-never-entered sections.yard',
      'error section-never-entered sections.well',
    ]);
  });
});

describe('a text that no game can show', () => {
  const body = (...when: (Json | undefined)[]) => ({
    type: 'choices',
    body: [{ textKey: 't' }, ...when.map((one) => ({ textKey: 't', ...(one && { when: one }) }))],
  });
  const loud = { type: 'stat', stat: 'money', atLeast: 9 };

  /** The hall is entered with the warning, or richer, but never both. */
  const hall = (...when: Json[]) =>
    rawStory({
      start: choices([
        choice('warned', 'hall', { effects: [add('warned')] }),
        choice('rich', 'hall', { effects: [addStat('money', 4)] }),
      ]),
      hall: { ...body(...when), choices: [choice('end', 'won')] },
      won,
    });

  it('is told, by the place of the text', () => {
    expect(found(hall({ type: 'all', of: [has('warned'), loud] }, has('warned'), loud))).toEqual([
      'warning text-never-read sections.hall.body.1',
    ]);
  });

  it('is told of one that needs a number no game comes to', () => {
    expect(found(hall({ type: 'stat', stat: 'money', atLeast: 10 }))).toEqual([
      'warning text-never-read sections.hall.body.1',
    ]);
  });

  it('is told though a walkthrough begins with what no game can have found', () => {
    // Who has reached the ending has found the secret with it: none has the one without the other.
    const raw = rawStory({
      start: choices([choice('end', 'won')], {
        textKey: undefined,
        body: [
          { textKey: 't' },
          {
            textKey: 't',
            when: {
              type: 'all',
              of: [
                { type: 'endingReached', ending: 'victory' },
                not({ type: 'secretDiscovered', secret: 'map' }),
              ],
            },
          },
        ],
      }),
      won: ending('victory', { onEnter: [{ type: 'discoverSecret', secret: 'map' }] }),
    });
    const withWalk = (extra: Json) => {
      const walk = { name: 'w', actions: ['end'], reach: { ending: 'victory' }, ...extra };
      const input = { story: raw, locales: { it: {} }, walkthroughs: { walkthroughs: [walk] } };
      return reviewStory(input).findings.map(({ code }) => code);
    };
    expect(withWalk({})).toContain('text-never-read');
    const given = withWalk({ endings: ['victory'] });
    expect(given).toContain('text-never-read');
    expect(given).not.toContain('walkthrough-failed');
  });

  // The same of a secret, and of a page an earlier game has seen: who wrote the walkthrough says so.
  it('takes no secret nor page given to a walkthrough for one that games find', () => {
    const read = (when: Json) => ({
      textKey: undefined,
      body: [{ textKey: 't' }, { textKey: 't', when }],
    });
    const secret = { type: 'secretDiscovered', secret: 'map' };
    const learn = { type: 'discoverSecret', secret: 'map' };
    const walked = (raw: Json, walk: Json) => {
      const walkthroughs = { walkthroughs: [{ name: 'w', reach: { ending: 'victory' }, ...walk }] };
      return reviewStory({ story: raw, locales: { it: {} }, walkthroughs }).findings.map(
        ({ code }) => code,
      );
    };
    const expectUnread = (raw: Json, walk: Json) => {
      const codes = walked(raw, walk);
      expect(codes).toContain('text-never-read');
      expect(codes).not.toContain('walkthrough-failed');
    };

    // The secret is found with the ending: none has the one without the other.
    const alone = { type: 'all', of: [secret, not({ type: 'endingReached', ending: 'victory' })] };
    const found = rawStory({
      start: choices([choice('end', 'won')], read(alone)),
      won: ending('victory', { onEnter: [learn] }),
    });
    expectUnread(found, { actions: ['end'], secrets: ['map'] });

    // The room is entered only without the secret, and gives it: none comes to it a second time.
    const once = rawStory({
      start: choices([choice('in', 'room', { when: not(secret) }), choice('end', 'won')]),
      room: choices([choice('end', 'won')], {
        ...read(not({ type: 'firstVisitEver' })),
        onEnter: [learn],
      }),
      won,
    });
    expectUnread(once, { actions: ['in', 'end'], visited: ['room'] });
  });

  it('is told on the page of an ending too', () => {
    const raw = hall();
    const page = { type: 'ending', ending: 'victory', body: [{ textKey: 't' }, { textKey: 't' }] };
    Object.assign(page.body[1] as Json, { when: { type: 'all', of: [has('warned'), loud] } });
    Object.assign(raw.sections as Json, { won: page });
    expect(found(raw)).toEqual(['warning text-never-read sections.won.body.1']);
    Object.assign(page.body[1] as Json, { when: loud });
    expect(found(raw)).toEqual([]);
  });

  it('is not told of one that games show, however seldom', () => {
    // One game in about 16000 takes the long way: no random game does, so the states must tell.
    const steps = Array.from({ length: 14 }, (_, i) => `s${i}`);
    const raw = rawStory({
      start: choices([choice('on', 's0')]),
      ...Object.fromEntries(
        steps.map((name, i) => [
          name,
          choices([
            choice('on', steps[i + 1] ?? 'hall', i === 13 ? { effects: [add('warned')] } : {}),
            choice('off', 'hall'),
          ]),
        ]),
      ),
      hall: { ...body(has('warned')), choices: [choice('end', 'won')] },
      won,
    });
    expect(found(raw)).toEqual([]);
  });

  it('is told of a locked choice that is never locked', () => {
    const raw = (atLeast: number) =>
      rawStory({
        start: choices([
          choice('end', 'won'),
          choice('buy', 'won', {
            when: { type: 'stat', stat: 'money', atLeast },
            lockedTextKey: 't',
          }),
        ]),
        won,
      });
    expect(found(raw(5))).toEqual([
      'warning text-never-read sections.start.choices.1.lockedTextKey',
    ]);
    expect(found(raw(6))).toEqual(['error choice-never-available sections.start.choices.1']);
  });

  it('is not told when not every state was looked at, but how many are not known is', () => {
    const raw = hall({ type: 'all', of: [has('warned'), loud] }, has('warned'));
    const review = (options: CheckOptions) =>
      reviewStory({ story: raw, locales: { it: {} } }, options);
    expect(found(raw, { maxStates: 2, randomGames: 20 })).toEqual([
      'warning exploration-incomplete ',
    ]);
    expect(review({ maxStates: 2, randomGames: 20 }).report?.texts).toEqual({
      unknown: 1,
      total: 2,
    });
    expect(review({}).report?.texts).toEqual({ unknown: 0, total: 2 });
  });

  it('is not told when looking for it takes more states than are allowed', () => {
    // Only the text asks about the warning, so without it there are half as many states.
    const never = { type: 'all', of: [has('warned'), { type: 'day', atLeast: 9 }] };
    const raw = rawStory(
      {
        start: choices([
          choice('warned', 'on', { effects: [add('warned')] }),
          choice('plain', 'on'),
        ]),
        on: choices([choice('on', 'hall')]),
        hall: { ...body(never), choices: [choice('end', 'won')] },
        won,
      },
      { calendar },
    );
    const at = (maxStates: number) =>
      reviewStory({ story: raw, locales: { it: {} } }, { maxStates });
    const told = ({ findings }: ReturnType<typeof at>) =>
      findings.filter(({ code }) => code === 'text-never-read').length;
    const few = at(4);
    expect(few.report).toMatchObject({ complete: true, texts: { unknown: 1, total: 1 } });
    expect(told(few)).toBe(0);
    const enough = at(20);
    expect(enough.report).toMatchObject({ states: 4, texts: { unknown: 0, total: 1 } });
    expect(told(enough)).toBe(1);
  });
});

describe('looking for the texts no game has read yet', () => {
  /** Every condition a book asks anywhere, as if each of its pages had a text for it. */
  const asked = (story: ReturnType<typeof parseStory>): TextCondition[] => {
    const all: TextCondition['condition'][] = [];
    for (const section of Object.values(story.sections)) {
      const choices = section.type === 'choices' ? section.choices : [];
      const effects = [...section.onEnter, ...choices.flatMap((one) => one.effects)];
      all.push(...[...effects, ...choices].flatMap(({ when }) => (when ? [when] : [])));
    }
    return Object.keys(story.sections).flatMap((section) =>
      all.slice(0, 6).map((condition) => ({ section, condition })),
    );
  };

  it.each([false, true])(
    'finds those that exploring the whole book does (chapters: %s)',
    (cut) => {
      let some = 0;
      let none = 0;
      for (let seed = 1; seed <= 150; seed += 1) {
        const story = parseStory(randomStoryWithNumbers(seed, cut));
        const texts = asked(story);
        const whole = explore(story, 100_000, new Set(), { texts });
        const found = lookForTexts(story, 100_000, texts);
        expect(whole.complete).toBe(true);
        expect([seed, [...found.read].sort()]).toEqual([seed, [...whole.read].sort()]);
        expect(found.complete).toBe(true);
        some += found.read.size;
        none += texts.length - found.read.size;
      }
      expect(some).toBeGreaterThan(100);
      expect(none).toBeGreaterThan(100);
    },
    120_000,
  );

  it('stops as soon as they have all been seen', () => {
    const story = parseStory(collector(8, 3));
    const shown: TextCondition = {
      section: 'start',
      condition: { type: 'keyword', keyword: 'thing-0' },
    };
    const never: TextCondition = {
      section: 'start',
      condition: { type: 'not', condition: { type: 'stat', stat: 'coins', atLeast: 0 } },
    };
    const early = lookForTexts(story, 1000, [shown]);
    const late = lookForTexts(story, 1000, [shown, never]);
    expect(early.read).toEqual(new Set([0]));
    expect(late).toMatchObject({ read: new Set([0]), complete: true });
    expect(early.states).toBeLessThan(late.states / 2);
    expect(lookForTexts(story, 20, [shown, never]).complete).toBe(false);
  });
});

describe('what was not looked at whole', () => {
  it('does not make a locked choice pass for one that is never locked', () => {
    // It is locked to those who come the long way, which is past the limit.
    const raw = rawStory({
      start: choices([choice('short', 'door', { effects: [add('warned')] }), choice('on', 'a')]),
      a: choices([choice('on', 'b')]),
      b: choices([choice('on', 'door')]),
      door: choices([
        choice('end', 'won'),
        choice('open', 'won', { when: has('warned'), lockedTextKey: 't' }),
      ]),
      won,
    });
    const told = ['warning exploration-incomplete '];
    expect(found(raw)).toEqual([]);
    expect(found(raw, { maxStates: 3, randomGames: 0 })).toEqual(told);
  });

  it('leaves what the links show of a chapter that leads to one not looked at whole', () => {
    const names = Array.from({ length: 5 }, (_, i) => `k${i}`);
    const story = {
      ...rawStory(
        {
          start: choices([choice('end', 'won'), choice('on', 'road')], { chapter: 'one' }),
          road: choices([choice('on', 'pit')], { chapter: 'one' }),
          won: { ...won, chapter: 'one' },
          pit: choices(
            names.map((name) =>
              choice(name, 'pit', { when: not(has(name)), effects: [add(name)] }),
            ),
            { chapter: 'two' },
          ),
        },
        { keywords: names },
      ),
      chapters: [
        { id: 'one', titleKey: 't', start: 'start' },
        { id: 'two', titleKey: 't', start: 'pit' },
      ],
    };
    const told = found(story, { maxStates: 6, randomGames: 0 });
    expect(told).toContain('warning exploration-incomplete chapters.1');
    expect(told.filter((line) => line.includes('no-way-to-ending'))).toEqual([
      'error no-way-to-ending sections.road',
      'error no-way-to-ending sections.pit',
    ]);
  });
});
