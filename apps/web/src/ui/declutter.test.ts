/** Which names of a map are shown, so that none covers another. */
import { describe, expect, it } from 'vitest';
import { uncovered } from './declutter';

const box = (left: number, top: number, width = 40, height = 16) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe('the names of a map', () => {
  it('are all shown when none covers another', () => {
    expect(uncovered([box(0, 0), box(50, 0), box(0, 20)], [0, 1, 2])).toEqual([true, true, true]);
  });

  it('give way to those that come first', () => {
    const boxes = [box(0, 0), box(30, 8), box(60, 0)];

    expect(uncovered(boxes, [0, 1, 2])).toEqual([true, false, true]);
    expect(uncovered(boxes, [1, 0, 2])).toEqual([false, true, false]);
  });

  // A hidden name covers nothing.
  it('are kept when only a hidden one would have covered them', () => {
    expect(uncovered([box(0, 0), box(30, 0), box(65, 0)], [0, 1, 2])).toEqual([true, false, true]);
  });

  it('may touch', () => {
    expect(uncovered([box(0, 0), box(40, 0), box(0, 16)], [0, 1, 2])).toEqual([true, true, true]);
  });
});
