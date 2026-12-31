/**
 * How many times one source has sent something of late, without keeping the source: what is kept is
 * a digest of it with a salt made at random, in the memory of this instance of the worker only,
 * and forgotten after the window. It is written nowhere, and the salt never leaves the instance.
 * The salt is replaced at every window; the one before is used only to find what was counted under
 * it, and is then forgotten too.
 *
 * An instance counts only what reaches it, and may be dropped at any time: it slows one source down,
 * and what bounds all of them together is the limits on the database.
 */
import type { Source } from './source';

export const WINDOW_MS = 10 * 60 * 1000;
/** Beyond these the oldest is forgotten, so that the memory does not grow with the sources. */
const SOURCES = 10_000;
/** How often what has expired is looked for: going through all of it at every turn costs. */
const SWEEP_MS = 60 * 1000;

const digest = async (salt: string, source: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + source));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export function createLimiter(now: () => number) {
  const seen = new Map<string, number[]>();
  let swept = 0;
  // Made at the first use: a worker may draw nothing at random before it is asked something.
  let salts: { current: string; before: string | undefined; made: number } | undefined;

  /**
   * How many seconds the sender has to wait; 0 when it may go on, which counts as a turn of each of
   * its sources. It may not while any of them has had its share of `max`.
   */
  return async (sources: readonly Source[], max: number): Promise<number> => {
    const time = now();
    if (!salts || time - salts.made >= WINDOW_MS) {
      salts = { current: crypto.randomUUID(), before: salts?.current, made: time };
    }
    const { current, before } = salts;
    const asked = await Promise.all(
      sources.map(async ({ key, share }) => ({
        key: await digest(current, key),
        old: before === undefined ? undefined : await digest(before, key),
        max: max * share,
      })),
    );
    // Nothing is waited for from here on: two requests at once cannot both take the last turn.
    if (time - swept >= SWEEP_MS) {
      swept = time;
      for (const [other, turns] of seen) {
        if ((turns.at(-1) ?? 0) <= time - WINDOW_MS) {
          seen.delete(other);
        }
      }
    }
    const counted = asked.map(({ key, old, max }) => {
      const earlier = old === undefined ? [] : (seen.get(old) ?? []);
      const turns = [...earlier, ...(seen.get(key) ?? [])].filter(
        (turn) => turn > time - WINDOW_MS,
      );
      if (old !== undefined && seen.delete(old)) {
        seen.set(key, turns);
      }
      return { key, max, turns };
    });
    const waits = counted
      .filter(({ max, turns }) => turns.length >= max)
      .map(({ turns }) => Math.ceil(((turns[0] ?? time) + WINDOW_MS - time) / 1000));
    if (waits.length > 0) {
      return Math.max(...waits);
    }
    for (const { key, turns } of counted) {
      if (!seen.has(key) && seen.size >= SOURCES) {
        seen.delete(seen.keys().next().value as string);
      }
      seen.set(key, [...turns, time]);
    }
    return 0;
  };
}
