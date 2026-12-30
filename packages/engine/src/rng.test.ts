import { describe, expect, it } from 'vitest';
import { nextUint32, rollDice } from './rng';

// Reference sequences computed outside this code base from the mulberry32 definition.
// Saved games depend on them: changing the generator breaks replays.
const REFERENCE: [seed: number, values: number[]][] = [
  [0, [1144304738, 1416247, 958946056, 627933444, 2007157716]],
  [1, [2693262067, 11749833, 2265367787, 4213581821, 4159151403]],
  [42, [2581720956, 1925393290, 3661312704, 2876485805, 750819978]],
  [4294967295, [3850105811, 813802916, 3073704848, 4054706436, 3630262831]],
];

describe('seeded generator', () => {
  it.each(REFERENCE)('produces the reference sequence for seed %i', (seed, expected) => {
    let state = seed;
    const values = expected.map(() => {
      const step = nextUint32(state);
      state = step.state;
      return step.value;
    });

    expect(values).toEqual(expected);
  });

  it('keeps its state an unsigned 32-bit integer', () => {
    let state = 4294967295;
    for (let i = 0; i < 100; i += 1) {
      state = nextUint32(state).state;
      expect(state).toBe(state >>> 0);
    }
  });
});

describe('dice', () => {
  it('rolls the reference faces and advances the state', () => {
    expect(rollDice(42, { count: 10, sides: 6 })).toEqual({
      values: [1, 5, 1, 6, 1, 4, 5, 6, 1, 4],
      state: 1135788988,
    });
  });

  it('stays within range and reaches every face', () => {
    const { values } = rollDice(7, { count: 600, sides: 6 });

    expect(new Set(values)).toEqual(new Set([1, 2, 3, 4, 5, 6]));
  });

  it('redraws values that would bias the faces', () => {
    // With 3 * 2^30 sides the top quarter of the raw outputs is an incomplete block. The fourth and
    // fifth outputs of seed 1 fall in it, so the fourth face comes from the sixth output.
    expect(rollDice(1, { count: 4, sides: 3 * 2 ** 30 })).toEqual({
      values: [2693262068, 11749834, 2265367788, 1207330353],
      state: 2399460287,
    });
  });
});
