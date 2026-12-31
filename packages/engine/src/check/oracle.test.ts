/**
 * What the explorer finds with its shortcuts, against a plain search of every game the engine can
 * play. Small random stories with everything the format offers.
 */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { plainSearch } from '../testing/plain-search';
import { randomStoryWithAdditions } from '../testing/random-story';
import { timeTriggersOf } from '../time';
import { explore } from './explore';

const list = (names: Iterable<string | number>) => [...names].map(String).sort();

describe('the exploration against a plain search of the engine', () => {
  it('finds the same places, choices, thresholds and dead ends in random stories', () => {
    let compared = 0;
    let withLocks = 0;
    let withThresholdsMissed = 0;
    for (let seed = 1; seed <= 500; seed += 1) {
      const story = parseStory(randomStoryWithAdditions(seed, 5 + (seed % 5)));
      const whole = plainSearch(story, 60_000);
      if (!whole) {
        continue;
      }
      const result = explore(story, 500_000, new Set());
      const findings = result.findings.map(({ code, location }) => ({ code, path: location.path }));
      const paths = (code: string) =>
        findings.filter((found) => found.code === code).map((found) => found.path);
      const at = `seed ${seed}`;

      expect(result.complete, at).toBe(true);
      expect(list(result.entered), at).toEqual(list(whole.entered));
      expect(list(result.open), at).toEqual(list(whole.open));
      expect(list(paths('soft-lock')), at).toEqual(
        list([...whole.locked].map((name) => `sections.${name}`)),
      );
      // Those no game can ever reach are reported with the story, not by the exploration.
      const missed = timeTriggersOf(story)
        .map((_, i) => i)
        .filter((i) => !whole.due.has(i));
      for (const path of paths('threshold-never-reached')) {
        expect(
          missed.map((i) => `calendar.triggers.${i}`),
          at,
        ).toContain(path);
      }
      compared += 1;
      withLocks += whole.locked.size > 0 ? 1 : 0;
      withThresholdsMissed += missed.length > 0 ? 1 : 0;
    }
    // Enough of them are small enough to be searched whole, and they are not all sound.
    expect(compared).toBeGreaterThan(300);
    expect(withLocks).toBeGreaterThan(20);
    expect(withThresholdsMissed).toBeGreaterThan(5);
  }, 240_000);
});
