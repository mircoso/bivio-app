/**
 * The explorer forgets what can no longer matter from where the reader is. It must find exactly what
 * it finds without forgetting it, with fewer states.
 */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import type { Story } from '../schema';
import { randomStory, randomStoryWithAdditions } from '../testing/random-story';
import { choice, choices, ending, rawStory } from '../testing/story';
import { explore } from './explore';

const where = (story: Story, liveness: boolean) => {
  const result = explore(story, 500_000, new Set(), { liveness });
  return {
    findings: result.findings.map(({ code, location }) => `${code} ${location.path}`).sort(),
    complete: result.complete,
    states: result.states,
  };
};

describe('forgetting what can no longer matter', () => {
  it('finds the same on a thousand random stories, with no more states', () => {
    let before = 0;
    let after = 0;
    let faulty = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      const story = parseStory(randomStory(seed));
      const full = where(story, false);
      const reduced = where(story, true);

      expect(full.complete, `seed ${seed}`).toBe(true);
      expect(reduced.findings, `seed ${seed}`).toEqual(full.findings);
      expect(reduced.states, `seed ${seed}`).toBeLessThanOrEqual(full.states);
      before += full.states;
      after += reduced.states;
      faulty += full.findings.length > 0 ? 1 : 0;
    }
    // The stories are varied enough to say something: some with faults, and states to spare.
    expect(faulty).toBeGreaterThan(100);
    expect(after).toBeLessThan(before * 0.95);
  }, 60_000);

  it('finds the same with conditions on effects, first visits and timed thresholds', () => {
    let before = 0;
    let after = 0;
    let faulty = 0;
    for (let seed = 1; seed <= 600; seed += 1) {
      const story = parseStory(randomStoryWithAdditions(seed));
      const full = where(story, false);
      const reduced = where(story, true);

      expect(full.complete, `seed ${seed}`).toBe(true);
      expect(reduced.findings, `seed ${seed}`).toEqual(full.findings);
      expect(reduced.states, `seed ${seed}`).toBeLessThanOrEqual(full.states);
      before += full.states;
      after += reduced.states;
      faulty += full.findings.length > 0 ? 1 : 0;
    }
    expect(faulty).toBeGreaterThan(60);
    expect(after).toBeLessThan(before);
  }, 120_000);

  it('merges what differs only in things nothing ahead asks about', () => {
    const add = (keyword: string) => ({ effects: [{ type: 'addKeyword', keyword }] });
    const story = parseStory(
      rawStory(
        {
          start: choices([choice('a', 'gate', add('warned')), choice('b', 'gate')]),
          gate: choices([
            choice('tell', 'far', { when: { type: 'keyword', keyword: 'warned' } }),
            choice('go', 'far'),
          ]),
          far: choices([choice('on', 'farther')]),
          farther: choices([choice('end', 'won')]),
          won: ending('victory'),
        },
        { stats: {}, items: {} },
      ),
    );

    const full = where(story, false);
    const reduced = where(story, true);

    expect(reduced.findings).toEqual(full.findings);
    // Past the gate the two roads are one.
    expect(full.states - reduced.states).toBe(2);
  });

  it('keeps what a threshold reads, wherever it may send the reader', () => {
    const story = parseStory(
      rawStory(
        {
          start: choices([
            choice('tire', 'room', { effects: [{ type: 'setStat', stat: 'health', value: 0 }] }),
            choice('go', 'room'),
          ]),
          room: choices([choice('on', 'won')]),
          faint: ending('defeat'),
          won: ending('victory'),
        },
        {
          stats: {
            health: { nameKey: 'stat.health', initial: 3, triggers: [{ atMost: 0, to: 'faint' }] },
          },
          items: {},
        },
      ),
    );

    expect(where(story, true).findings).toEqual(where(story, false).findings);
    expect(where(story, true).findings).toEqual([]);
  });
});
