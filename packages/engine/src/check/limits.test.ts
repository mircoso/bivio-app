/**
 * Where a search stops besides the number of states: with the stats followed by themselves few
 * states may take a great deal of time and memory. What is said of a book cut short must be true.
 */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { collector } from '../testing/collector';
import { randomStoryWithNumbers } from '../testing/random-story';
import { choice, choices, ending, rawStory } from '../testing/story';
import { explore, type ExplorationResult } from './explore';
import { limitsFor, type Limits } from './search';

const cut = ({ findings }: ExplorationResult) =>
  findings.filter(({ code }) => code === 'exploration-incomplete').map(({ details }) => details);
const certain = ({ findings }: ExplorationResult) =>
  findings
    .filter(({ code }) => code !== 'exploration-incomplete')
    .map(({ code, location }) => `${code} ${location.path}`);

describe('a book whose numbers take more than its states', () => {
  it('stops for the time it takes, and says how far it got', () => {
    // A million states go through a thousand combinations each, over and over: it would take hours.
    const book = parseStory(collector(20, 30));
    const result = explore(book, 10_000, new Set());

    expect(result.complete).toBe(false);
    expect(cut(result)).toEqual([
      {
        states: String(result.states),
        stopped: 'work',
        stats: 'coins, debts',
        combinations: '961',
      },
    ]);
    expect(result.states).toBeLessThanOrEqual(10_000);
    expect(certain(result)).toEqual([]);
  }, 120_000);

  it('stops for the memory it takes', () => {
    const book = parseStory(collector(20, 89));
    const limits = { bytes: 2 ** 23 };
    const result = explore(book, 1_000_000, new Set(), { limits });

    expect(cut(result)).toMatchObject([{ stopped: 'memory', combinations: '8100' }]);
    // A set of combinations takes about a thousand bytes, with those that wait as many again.
    expect(result.states).toBeGreaterThan(2000);
    expect(result.states).toBeLessThan(9000);
    expect(certain(result)).toEqual([]);
  }, 120_000);

  it('is explored whole when it takes less, and by more states allowed', () => {
    const book = parseStory(collector(8, 30));
    expect(explore(book, 1000, new Set())).toMatchObject({ complete: true, states: 257 });
    expect(limitsFor(1_000_000).work).toBe(100 * limitsFor(10_000).work);
    expect(limitsFor(1)).toEqual(limitsFor(10_000));
  }, 60_000);

  it('counts both the values that are moved and the ways played again for some of them', () => {
    const stoppedBy = (book: Record<string, unknown>, work: number) =>
      cut(explore(parseStory(book), 1_000_000, new Set(), { limits: { work } }))[0]?.stopped;
    // Few ways to play and many values: nearly all of it is moving them.
    expect(stoppedBy(collector(8, 89), 7e7)).toBe('work');
    expect(stoppedBy(collector(8, 89), 5e8)).toBeUndefined();

    // One state, where each of thirty values opens one choice more: nearly all of it is playing.
    const shop = rawStory(
      {
        start: choices([
          choice('earn', 'start', { effects: [{ type: 'changeStat', stat: 'coins', by: 1 }] }),
          choice('end', 'won'),
          ...Array.from({ length: 30 }, (_, i) =>
            choice(`buy-${i}`, 'won', { when: { type: 'stat', stat: 'coins', atLeast: i + 1 } }),
          ),
        ]),
        won: ending('victory'),
      },
      { stats: { coins: { nameKey: 't', initial: 0, max: 30 } } },
    );
    expect(stoppedBy(shop, 5e5)).toBe('work');
    expect(stoppedBy(shop, 1e7)).toBeUndefined();
  }, 120_000);

  it('bounds the going back from the endings too', () => {
    // Only with the most of both may one leave: back from there, it goes a value at a time.
    const more = (stat: string) => ({ effects: [{ type: 'changeStat', stat, by: 1 }] });
    const full = (stat: string) => ({ type: 'stat', stat, atLeast: 40 });
    const raw = rawStory(
      {
        start: choices([
          choice('earn', 'start', more('coins')),
          choice('owe', 'start', more('debts')),
          choice('out', 'won', { when: { type: 'all', of: [full('coins'), full('debts')] } }),
        ]),
        won: ending('victory'),
      },
      {
        stats: {
          coins: { nameKey: 't', initial: 0, max: 40 },
          debts: { nameKey: 't', initial: 0, max: 40 },
        },
      },
    );
    const at = (work: number) => explore(parseStory(raw), 1000, new Set(), { limits: { work } });
    const whole = at(1e7);
    expect(whole.complete).toBe(true);
    const short = at(1e5);
    expect(short.counted).toBe(whole.counted);
    expect(cut(short)[0]?.stopped).toBe('work');
    expect(certain(short)).toEqual([]);
  });

  describe('counts as memory', () => {
    const names = Array.from({ length: 6 }, (_, i) => `k${i}`);
    const has = (keyword: string) => ({ type: 'keyword', keyword });
    const more = (stat: string) => ({ effects: [{ type: 'changeStat', stat, by: 1 }] });
    const full = (stat: string) => ({ type: 'stat', stat, atLeast: 40 });
    const two = {
      coins: { nameKey: 't', initial: 0, max: 40 },
      debts: { nameKey: 't', initial: 0, max: 40 },
    };
    const richOut = choice('out', 'won', {
      when: { type: 'all', of: [full('coins'), full('debts')] },
    });
    /** Each thing is picked up once, in any order: 64 states of one place. */
    const picks = names.map((name) =>
      choice(name, 'start', {
        when: { type: 'not', condition: has(name) },
        effects: [{ type: 'addKeyword', keyword: name }],
      }),
    );
    const won = ending('victory');
    const within = (raw: Record<string, unknown>, bytes: number) =>
      explore(parseStory(raw), 1000, new Set(), { limits: { bytes } });
    const expectCut = (raw: Record<string, unknown>, little: number, enough: number) => {
      expect(within(raw, enough).complete).toBe(true);
      const short = within(raw, little);
      expect(cut(short)[0]?.stopped).toBe('memory');
      expect(certain(short)).toEqual([]);
      return short;
    };

    it('the ways between the states', () => {
      // 65 states of four bytes each, and more than two thousand ways out of them.
      const doors = Array.from({ length: 30 }, (_, i) => choice(`door-${i}`, 'won'));
      const raw = rawStory({ start: choices([...picks, ...doors]), won }, { keywords: names });
      expectCut(raw, 20_000, 60_000);
    });

    it('the values that wait to go on', () => {
      // From the first place one may always leave, so going back keeps nothing of its values.
      const raw = rawStory(
        {
          start: choices([
            ...picks,
            choice('earn', 'start', more('coins')),
            choice('owe', 'start', more('debts')),
            choice('end', 'won'),
            choice('on', 'pit'),
          ]),
          pit: choices([richOut, choice('end', 'won')]),
          won,
        },
        { stats: two, keywords: names },
      );
      expectCut(raw, 27_000, 60_000);
    });

    /** A hundred places in a row, and out of the last only with the most of both. */
    const row = () => {
      const places = Array.from({ length: 100 }, (_, i) => `p${i}`);
      return rawStory(
        {
          start: choices([
            choice('earn', 'start', more('coins')),
            choice('owe', 'start', more('debts')),
            choice('on', 'p0'),
          ]),
          ...Object.fromEntries(
            places.map((place, i) => {
              const next = places[i + 1];
              return [
                place,
                choices(next ? [choice('on', next)] : [richOut, choice('stay', place)]),
              ];
            }),
          ),
          won,
        },
        { stats: two },
      );
    };

    it('the values that can end, going back from the endings', () => {
      const short = expectCut(row(), 40_000, 60_000);
      // All the states had been looked at.
      expect(short.counted).toBe(within(row(), 60_000).counted);
    });

    it('no more than two gigabytes, whatever the states allowed', () => {
      expect(limitsFor(1).bytes).toBe(2 ** 31);
      expect(limitsFor(8_000_000).bytes).toBe(2 ** 31);
    });

    it('apart from the work, which going back begins again', () => {
      // Going on takes about 600,000 and going back 340,000: each fits, the two together do not.
      const at = (work: number) =>
        explore(parseStory(row()), 1000, new Set(), { limits: { work } }).complete;
      expect(at(750_000)).toBe(true);
      expect(at(450_000)).toBe(false);
    });
  });

  it('counts the ways into a chapter by the memory they take too', () => {
    const names = Array.from({ length: 6 }, (_, i) => `k${i}`);
    const has = (keyword: string) => ({ type: 'keyword', keyword });
    const raw = {
      ...rawStory(
        {
          start: choices(
            [
              ...names.map((name) =>
                choice(name, 'start', { effects: [{ type: 'addKeyword', keyword: name }] }),
              ),
              choice('on', 'gate'),
            ],
            { chapter: 'one' },
          ),
          gate: choices(
            [
              choice('end', 'won'),
              ...names.map((name) => choice(name, 'won', { when: has(name) })),
            ],
            { chapter: 'two' },
          ),
          won: ending('victory', { chapter: 'two' }),
        },
        { keywords: names },
      ),
      chapters: [
        { id: 'one', titleKey: 't', start: 'start' },
        { id: 'two', titleKey: 't', start: 'gate', carries: { keywords: names } },
      ],
    };
    const story = parseStory(raw);
    expect(explore(story, 1000, new Set()).chapters?.[1]?.entries).toBe(64);
    const few = explore(story, 1000, new Set(), { limits: { bytes: 10_000 } });
    expect(few.chapters?.[1]).toMatchObject({ allEntries: false, seen: false });
    expect(few.chapters?.[1]?.entries).toBeLessThan(64);
    expect(cut(few).at(-1)).toMatchObject({ chapter: 'two' });
  });

  it('tells a dead end also when its example is too far to look for', () => {
    const raw = rawStory(
      {
        start: choices([
          choice('earn', 'start', { effects: [{ type: 'changeStat', stat: 'coins', by: 1 }] }),
          choice('on', 'pit', { when: { type: 'stat', stat: 'coins', atLeast: 9 } }),
          choice('end', 'won'),
        ]),
        pit: choices([choice('wait', 'pit')]),
        won: ending('victory'),
      },
      { stats: { coins: { nameKey: 't', initial: 0, max: 9 } } },
    );
    const at = (limits: Partial<Limits>) =>
      explore(parseStory(raw), 1000, new Set(), { limits }).findings.map(({ code, details }) => [
        code,
        details.actions,
      ]);
    expect(at({})).toEqual([['soft-lock', `${'earn > '.repeat(9)}on`]]);
    expect(at({ example: 3 })).toEqual([['soft-lock', 'the way there is too long to look for']]);
  });
});

describe('a random story cut short', () => {
  it('is never said to have what it has not', () => {
    const seen = { work: 0, memory: 0, back: 0, locks: 0 };
    for (let seed = 400_001; seed <= 401_200; seed += 1) {
      const story = parseStory(randomStoryWithNumbers(seed, seed % 2 === 0));
      const whole = explore(story, 1_000_000, new Set());
      const known = new Set(certain(whole));
      const some: Partial<Limits>[] = [500, 4000, 30_000].map((work) => ({ work }));
      some.push({ bytes: 200 }, { bytes: 1500 });
      for (const limits of some) {
        const part = explore(story, 1_000_000, new Set(), { limits });
        const at = `seed ${seed}, ${JSON.stringify(limits)}`;
        for (const line of certain(part)) {
          expect(known, at).toContain(line);
        }
        if (part.complete) {
          expect(certain(part).sort(), at).toEqual([...known].sort());
          expect(part.counted, at).toBe(whole.counted);
          continue;
        }
        const stopped = cut(part).map((details) => details.stopped);
        seen.work += stopped.includes('work') ? 1 : 0;
        seen.memory += stopped.includes('memory') ? 1 : 0;
        // All the states were looked at, and only going back from the endings was cut.
        seen.back += part.counted === whole.counted ? 1 : 0;
        seen.locks += certain(part).some((line) => line.startsWith('soft-lock')) ? 1 : 0;
      }
    }
    for (const [what, times] of Object.entries(seen)) {
      expect(times, what).toBeGreaterThan(50);
    }
  }, 600_000);
});
