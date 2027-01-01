import { describe, expect, it } from 'vitest';
import { parseStory } from '../parse';
import type { Condition } from '../schema';
import { calendar, choice, choices, ending, rawStory } from '../testing/story';
import { timeline } from './timeline';

const SLOTS = calendar.slots.map(({ id }) => id);
const story = parseStory(
  rawStory(
    { start: choices([choice('end', 'won')]), won: ending('victory') },
    { stats: {}, items: {}, secrets: {}, keywords: [], calendar },
  ),
);
const from = (day: number): Condition => ({ type: 'day', atLeast: day });
const at = (slot: string): Condition => ({ type: 'timeSlot', slot });

/** What each condition answers from a moment on, for long enough to see all there is. */
function answers(asked: (day: number, slot: string) => boolean[], first: number, length: number) {
  return Array.from({ length }, (_, i) => {
    const moment = first + i;
    const slot = SLOTS[moment % SLOTS.length] as string;
    return asked(Math.floor(moment / SLOTS.length) + 1, slot)
      .map(Number)
      .join('');
  }).join(' ');
}

describe('the moments that the rules can tell apart', () => {
  it.each([
    ['nothing is asked', [], () => []],
    ['a slot', [at(SLOTS[1] as string)], (_: number, slot: string) => [slot === SLOTS[1]]],
    ['a day', [from(4)], (day: number) => [day >= 4]],
    [
      'some days, and a slot of theirs',
      [
        { type: 'day', atLeast: 2, atMost: 3 },
        { type: 'all', of: [from(5), at(SLOTS[0] as string)] },
        { type: 'not', condition: { type: 'any', of: [from(3), at(SLOTS[1] as string)] } },
      ],
      (day: number, slot: string) => [
        day >= 2 && day <= 3,
        day >= 5 && slot === SLOTS[0],
        !(day >= 3 || slot === SLOTS[1]),
      ],
    ],
  ] as [string, Condition[], (day: number, slot: string) => boolean[]][])(
    'are those from which something is answered differently: %s',
    (_, conditions, asked) => {
      const moment = timeline(story, conditions);
      const count = 8 * SLOTS.length;
      const futures = Array.from({ length: count }, (_, i) => answers(asked, i, count));

      futures.forEach((future, i) => {
        const earliest = futures.indexOf(future);
        expect(
          moment({ day: Math.floor(i / SLOTS.length) + 1, slot: i % SLOTS.length }),
          `moment ${i}`,
        ).toEqual({
          day: Math.floor(earliest / SLOTS.length) + 1,
          slot: earliest % SLOTS.length,
        });
      });
    },
  );

  // Work that grew with the square of the days took many minutes here.
  it('are found at once however far the time goes on', () => {
    const moment = timeline(story, [from(10_000)]);

    expect(moment({ day: 9_999, slot: 0 })).toEqual({ day: 9_999, slot: 0 });
    expect(moment({ day: 12_000, slot: 1 })).toEqual({ day: 10_000, slot: 0 });
  }, 10_000);
});
