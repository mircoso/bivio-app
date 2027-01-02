// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createPacing } from './adPacing';

/** Goes through pages that would each have one, and says which did. */
const walk = (pacing: ReturnType<typeof createPacing>, ids: readonly string[]) =>
  ids.map((id) => pacing.place({}, id, () => 3) !== null);

describe('how often the pages of a reading have an advert', () => {
  it('is one page in four at most, from the first page read on', () => {
    const shown = walk(
      createPacing(() => 4),
      [...'abcdefghijkl'],
    );
    expect(shown.flatMap((had, page) => (had ? [page + 1] : []))).toEqual([4, 8, 12]);
    for (let from = 0; from + 4 <= shown.length; from += 1) {
      expect(shown.slice(from, from + 4).filter(Boolean).length).toBeLessThanOrEqual(1);
    }
  });

  it('waits for a page that may have one, and then counts from it', () => {
    const pacing = createPacing(() => 4);
    const long = new Set(['f', 'g', 'h', 'i', 'j']);
    const shown = [...'abcdefghijk'].filter(
      (id) => pacing.place({}, id, () => (long.has(id) ? 2 : null)) !== null,
    );
    expect(shown).toEqual(['f', 'j']);
  });

  it('says the same of a page however many times it is drawn, without looking again', () => {
    const pacing = createPacing(() => 1);
    const page = {};
    const find = vi.fn(() => 5);
    expect([1, 2, 3].map(() => pacing.place(page, 'a', find))).toEqual([5, 5, 5]);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('does not count a page come back to at once, nor gives it a second one', () => {
    const pacing = createPacing(() => 2);
    expect(walk(pacing, ['a', 'a', 'a', 'b', 'b', 'c', 'd'])).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
      true,
    ]);
  });
});
