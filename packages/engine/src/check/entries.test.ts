/** What the checker names as the cause of the entries of a chapter, from the entries themselves. */
import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine';
import { parseStory } from '../parse';
import type { Chapter } from '../schema';
import { ending, rawStory } from '../testing/story';
import { estimated, multipliers } from './entries';

const chapter: Chapter = {
  id: 'two',
  titleKey: 't',
  start: 'dawn',
  carries: { stats: [], items: [], keywords: [], variables: [], calendar: false, visited: [] },
};
const blank = createEngine(parseStory(rawStory({ start: ending('victory') }))).start({ seed: 1 });

interface Entry {
  stats?: Record<string, number>;
  keywords?: string[];
  visited?: string[];
}
const range = (count: number) => Array.from({ length: count }, (_, i) => i);

/** Each group as `names ×times`, the factor rounded to a tenth; only those that matter. */
function causes(carries: Partial<Chapter['carries']>, entries: readonly Entry[]): string[] {
  const found = multipliers(
    { ...chapter, carries: { ...chapter.carries, ...carries } },
    entries.map((entry) => ({ ...blank, ...entry })),
  );
  return found
    .map(({ things, times }) => [things.map(({ name }) => name).join('+'), times] as const)
    .filter(([, times]) => times >= 1.05)
    .map(([names, times]) => `${names} ×${Math.round(times * 10) / 10}`);
}

describe('what multiplies the entries of a chapter', () => {
  it('names together any number of things that say the same', () => {
    const stats = ['coins', 'spent', 'fame'];
    const entries = range(51).map((n) => ({ stats: { coins: n, spent: 50 - n, fame: n * 2 } }));

    expect(causes({ stats }, entries)).toEqual(['coins+spent+fame ×51']);
  });

  it('names the rooms that leave three traces each', () => {
    const rooms = range(12).map((n) => `r${n}`);
    const entries = range(2 ** 12).map((bits) => {
      const seen = rooms.filter((_, i) => bits & (1 << i));
      return {
        visited: seen,
        keywords: seen.map((room) => `clue-${room}`),
        stats: Object.fromEntries(rooms.map((room) => [room, seen.includes(room) ? 1 : 0])),
      };
    });
    const carries = { stats: rooms, visited: rooms, keywords: rooms.map((room) => `clue-${room}`) };

    expect(causes(carries, entries)).toEqual(
      rooms.map((room) => `${room}+clue-${room}+${room} ×2`),
    );
  });

  it('names what changes together also when it is worth less than twice', () => {
    // The cellar opens to those with four coins, and leaves a clue.
    const cellar = (clue: string[]) =>
      range(10).flatMap((coins): Entry[] => [
        { stats: { coins } },
        ...(coins >= 4 ? [{ stats: { coins }, visited: ['cellar'], keywords: clue }] : []),
      ]);
    const carries = { stats: ['coins'], visited: ['cellar'], keywords: ['clue'] };

    expect(causes(carries, cellar([]))).toEqual(['coins ×8', 'cellar ×1.6']);
    expect(causes(carries, cellar(['clue']))).toEqual(['coins ×8', 'clue+cellar ×1.6']);

    // As many traces as it leaves: no two of them may hide behind the third.
    const more = { ...carries, keywords: ['clue', 'scratch', 'cold'] };
    expect(causes(more, cellar(more.keywords))).toEqual([
      'coins ×8',
      'clue+scratch+cold+cellar ×1.6',
    ]);
  });

  it('names many things that go in pairs, however many the entries', () => {
    for (const count of [13, 14]) {
      const names = range(count).map((n) => `k${n}`);
      const entries = range(2 ** count).map((bits) => {
        const seen = names.filter((_, i) => bits & (1 << i));
        return { keywords: seen, visited: seen };
      });
      expect(causes({ keywords: names, visited: names }, entries)).toEqual(
        names.map((name) => `${name}+${name} ×2`),
      );
    }
  });

  it('counts how much each is worth on all the entries', () => {
    const names = range(14).map((n) => `k${n}`);
    const entries = range(2 ** 14).map((bits) => ({
      keywords: names.filter((_, i) => bits & (1 << i)),
    }));

    expect(causes({ keywords: names }, entries)).toEqual(names.map((name) => `${name} ×2`));
  });

  it('sees what changes together only in the last of many entries', () => {
    const clues = range(14).map((n) => `k${n}`);
    const carries = { stats: ['coins', 'spent'], keywords: clues };
    const first = range(2 ** 14).map((bits) => ({
      stats: { coins: 0, spent: 0 },
      keywords: clues.filter((_, i) => bits & (1 << i)),
    }));
    const always = range(48_000).map((n) => ({ stats: { coins: n + 1, spent: n + 1 } }));
    // Not always the same: now and then what was spent is one more.
    const mostly = always.flatMap((entry, n) =>
      n % 10 === 0 ? [entry, { stats: { coins: n + 1, spent: n + 2 } }] : [entry],
    );

    expect(causes(carries, [...first, ...always])[0]).toBe('coins+spent ×3.9');
    expect(causes(carries, [...first, ...mostly])[0]).toBe('coins+spent ×4.2');
  });

  it('keeps apart what changes together only in the first of many entries', () => {
    const stats = ['coins', 'spent'];
    const all = range(301).flatMap((coins) => range(301).map((spent) => ({ coins, spent })));
    const far = ({ coins, spent }: { coins: number; spent: number }) => Math.abs(coins - spent);
    const entries = all.sort((one, other) => far(one) - far(other)).map((of) => ({ stats: of }));

    expect(causes({ stats }, entries)).toEqual(['coins ×301', 'spent ×301']);
  });

  it('joins two things when together they are worth twice what they are apart', () => {
    const stats = ['a', 'b'];
    // Of the sixteen pairs of values, eight or nine.
    const eight = range(4).flatMap((a) => [0, 1].map((by) => ({ stats: { a, b: (a + by) % 4 } })));
    const nine = [...eight, { stats: { a: 0, b: 2 } }];
    // Thirteen of twenty-five: a little less than twice.
    const short = range(13).map((n) => ({ stats: { a: n % 5, b: (n + Math.floor(n / 5)) % 5 } }));

    expect(causes({ stats }, eight)).toEqual(['a+b ×8']);
    expect(causes({ stats }, nine)).toEqual(['a ×2.3', 'b ×2.3']);
    expect(causes({ stats }, short)).toEqual(['a ×2.6', 'b ×2.6']);
  });

  it('goes on when what seemed to go together the most turns out not to', () => {
    // With many entries the pairs are first compared by an estimate. By the count the first two
    // things are worth a little less than twice together, and the next two exactly twice.
    const near = (values: number, count: number) =>
      range(count).map((i) => [i % values, (i + Math.floor(i / values)) % values] as const);
    for (const more of [5, 6, 7]) {
      const entries = near(24, 289).flatMap(([a, b]) =>
        near(4, 8).flatMap(([c, d]) => range(more).map((e) => ({ stats: { a, b, c, d, e } }))),
      );
      expect(entries.length).toBeGreaterThan(10_000);
      expect(causes({ stats: ['a', 'b', 'c', 'd', 'e'] }, entries)).toEqual([
        'a ×12',
        'b ×12',
        'c+d ×8',
        `e ×${more}`,
      ]);
    }
  });

  it('joins more than two things when the others always tell what one is', () => {
    const stats = ['a', 'b', 'sum'];
    const entries = range(20).flatMap((a) =>
      range(20).map((b) => ({ stats: { a, b, sum: a + b } })),
    );

    expect(causes({ stats }, entries)).toEqual(['a+b+sum ×400']);
  });

  it('names a cause also when no two things alone are one', () => {
    // Any two of the four tell the other two.
    const stats = ['coins', 'spent', 'fame', 'days'];
    const entries = range(49).map((n) => {
      const [a, b] = [n % 7, Math.floor(n / 7)];
      return { stats: { coins: a, spent: b, fame: (a + b) % 7, days: (a + 2 * b) % 7 } };
    });
    expect(causes({ stats }, entries)).toEqual(['coins+spent+fame+days ×49']);

    // So it is when now and then one of them is out of place, which makes each worth a little.
    const stray = range(961).flatMap((n) => {
      const [a, b] = [n % 31, Math.floor(n / 31)];
      const at = { coins: a, spent: b, fame: (a + b) % 31, days: (a + 2 * b) % 31 };
      return [
        { stats: at },
        ...(n % 30 === 0 ? [{ stats: { ...at, days: (at.days + 1) % 31 } }] : []),
      ];
    });
    expect(causes({ stats }, stray)).toEqual(['coins+spent+fame+days ×994']);

    // Something that has nothing to do with them stays apart.
    const twice = entries.flatMap((entry) => [entry, { ...entry, keywords: ['warned'] }]);
    expect(causes({ stats, keywords: ['warned'] }, twice)).toEqual([
      'coins+spent+fame+days ×49',
      'warned ×2',
    ]);

    // Nor do things that say little become one, only because they were tried together.
    const rich = twice.flatMap((entry) =>
      range(7).map((money) => ({
        ...entry,
        stats: { ...entry.stats, rich: money > 3 ? 1 : 0, poor: money < 2 ? 1 : 0, money },
      })),
    );
    const carries = { stats: ['rich', 'poor', ...stats, 'money'] };
    const named = multipliers(
      { ...chapter, carries: { ...chapter.carries, ...carries } },
      rich.map((entry) => ({ ...blank, ...entry })),
    ).map(({ things }) => things.map(({ name }) => name).join('+'));
    expect(named).toEqual(['coins+spent+fame+days', 'money', 'rich', 'poor']);
  });
});

describe('the estimate of how many numbers are different', () => {
  it('is near the count, however full the places and whatever was there before', () => {
    const marks = new Uint8Array(2 ** 15);
    const none = new Int32Array(16_000);
    // Numbers that look like chance, each met several times or once.
    const mixed = (n: number) => Math.imul(n ^ (n >>> 7), 0x735a2d97) ^ (n * 0x9e3779b1);
    for (const count of [16_000, 100, 8000, 3, 12_000, 1000]) {
      const numbers = Int32Array.from(none, (_, i) => Math.imul(mixed((i % count) + 1), 1));
      const found = estimated(numbers, none, none, marks);
      expect(Math.abs(found / count - 1), `${count}: ${found}`).toBeLessThan(0.03);
    }
  });
});
