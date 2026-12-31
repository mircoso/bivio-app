/**
 * The exploration chapter by chapter against the same book explored in one piece, and against a
 * plain search of the engine. The stories are small and random, always the same.
 */
import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import { plainSearch } from '../testing/plain-search';
import { randomStoryInChapters } from '../testing/random-story';
import { explore, type ExplorationResult } from './explore';
import { graphFindings } from './graph';

const list = (names: Iterable<string>) => [...names].sort();

/** What was found and where; which game shows a dead end may differ. */
const verdict = ({ findings, states, complete, entered, open }: ExplorationResult) => ({
  findings: list(findings.map(({ level, code, location }) => `${level} ${code} ${location.path}`)),
  states,
  complete,
  entered: list(entered),
  open: list(open),
});

const reportedIn = (story: Parameters<typeof graphFindings>[0]) =>
  new Set(graphFindings(story).map(({ location }) => location.path.slice('sections.'.length)));

describe('the exploration of a book in chapters', () => {
  it('finds what an exploration in one piece finds, on thousands of stories', () => {
    const seen = { chapters: 0, locks: 0, locksCarriedBack: 0, never: 0, shut: 0, again: 0 };
    for (let seed = 1; seed <= 3000; seed += 1) {
      const story = parseStory(randomStoryInChapters(seed));
      const reported = reportedIn(story);

      const pieces = explore(story, 1_000_000, reported);
      const whole = explore(story, 1_000_000, reported, { inOnePiece: true });

      expect(verdict(pieces), `seed ${seed}`).toEqual(verdict(whole));
      expect(pieces.chapters?.map((chapter) => chapter.states).reduce((a, b) => a + b)).toBe(
        whole.states,
      );
      const codes = new Set(pieces.findings.map(({ code }) => code));
      const locked = new Set(
        pieces.findings.flatMap(({ code, location }) =>
          code === 'soft-lock' ? [story.sections[location.path.slice(9)]?.chapter] : [],
        ),
      );
      seen.chapters += story.chapters.length;
      seen.locks += codes.has('soft-lock') ? 1 : 0;
      seen.locksCarriedBack += locked.size > 1 ? 1 : 0;
      seen.never += codes.has('chapter-never-entered') ? 1 : 0;
      seen.shut += codes.has('choice-never-available') ? 1 : 0;
      seen.again += (pieces.chapters?.[0]?.entries ?? 0) > 1 ? 1 : 0;
    }
    // The stories are not all sound, nor all played once: every verdict has been compared.
    expect(seen.chapters).toBeGreaterThan(6000);
    for (const [what, times] of Object.entries(seen)) {
      expect(times, what).toBeGreaterThan(30);
    }
  }, 600_000);

  it('finds what a plain search of the engine finds', () => {
    let compared = 0;
    let withLocks = 0;
    for (let seed = 10_001; seed <= 11_000; seed += 1) {
      const story = parseStory(randomStoryInChapters(seed));
      const plain = plainSearch(story, 20_000);
      if (!plain) {
        continue;
      }
      const result = explore(story, 1_000_000, new Set());
      const paths = (code: string) =>
        result.findings.filter((found) => found.code === code).map((found) => found.location.path);
      const at = `seed ${seed}`;

      expect(list(result.entered), at).toEqual(list(plain.entered));
      expect(list(result.open), at).toEqual(list(plain.open));
      expect(list(paths('soft-lock')), at).toEqual(
        list([...plain.locked].map((name) => `sections.${name}`)),
      );
      expect(list(paths('chapter-never-entered')), at).toEqual(
        story.chapters.flatMap(({ start }, i) =>
          plain.entered.has(start) ? [] : [`chapters.${i}`],
        ),
      );
      for (const path of paths('threshold-never-reached')) {
        expect(plain.due.has(Number(path.split('.').at(-1))), at).toBe(false);
      }
      compared += 1;
      withLocks += plain.locked.size > 0 ? 1 : 0;
    }
    expect(compared).toBeGreaterThan(700);
    expect(withLocks).toBeGreaterThan(20);
  }, 600_000);
});
