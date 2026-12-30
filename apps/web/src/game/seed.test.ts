import { describe, expect, it } from 'vitest';
import { seedSource } from './seed';

describe('the seed of a new game', () => {
  it('is random', () => {
    const next = seedSource('', false);
    const seeds = new Set(Array.from({ length: 20 }, next));

    expect(seeds.size).toBeGreaterThan(1);
    expect([...seeds].every((seed) => Number.isSafeInteger(seed) && seed >= 0)).toBe(true);
  });

  it('can be fixed from the address in a test build', () => {
    expect(seedSource('?seed=5', true)()).toBe(5);
  });

  it('cannot be fixed from the address in a normal build', () => {
    const next = seedSource('?seed=5', false);

    expect(Array.from({ length: 5 }, next)).not.toEqual([5, 5, 5, 5, 5]);
  });

  it.each(['?seed=', '?seed=abc', '?seed=1.5'])('ignores %s', (search) => {
    const next = seedSource(search, true);

    expect(new Set(Array.from({ length: 10 }, next)).size).toBeGreaterThan(1);
  });
});
