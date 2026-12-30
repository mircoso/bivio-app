/** The most of an item a story lets the reader carry. */
import { describe, expect, it } from 'vitest';
import { checkStory } from './check/index';
import { parseStory } from './parse';
import { loadSave } from './save';
import { engineFor, pick } from './testing/engine';
import { choice, choices, ending, rawStory } from './testing/story';

const items = { coin: { nameKey: 'item.coin', max: 3 }, lamp: { nameKey: 'item.lamp' } };

const give = (item: string, quantity: number) => ({ type: 'addItem', item, quantity });
const take = (item: string, quantity: number) => ({ type: 'removeItem', item, quantity });
const has = (item: string, atLeast: number) => ({ type: 'item', item, atLeast });

/** Coins are earned and spent for as long as the reader likes. */
const market = (when: unknown = has('coin', 3)) => ({
  start: choices([
    choice('earn', 'start', { effects: [give('coin', 2), give('lamp', 2)] }),
    choice('spend', 'start', { effects: [take('coin', 1), take('lamp', 1)] }),
    choice('buy', 'end', { when }),
    choice('leave', 'end'),
  ]),
  end: ending('victory'),
});

const played = () => engineFor(market(), { items });

describe('the maximum of an item', () => {
  it('is kept by every effect that adds it, and leaves other items free', () => {
    const state = played().replay({ seed: 1 }, [pick('earn'), pick('earn'), pick('earn')]);

    expect(state.inventory).toEqual({ coin: 3, lamp: 6 });
  });

  it('counts from there when some is spent', () => {
    const state = played().replay({ seed: 1 }, [pick('earn'), pick('earn'), pick('spend')]);

    expect(state.inventory).toEqual({ coin: 2, lamp: 3 });
  });

  it.each([0, -1, 1.5])('cannot be %s', (max) => {
    const story = rawStory(market(), { items: { ...items, coin: { nameKey: 'item.coin', max } } });

    expect(() => parseStory(story)).toThrowError(
      expect.objectContaining({ name: 'StoryFormatError', code: 'invalid-story' }),
    );
  });

  it('is exceeded by no saved game', () => {
    const { story, replay } = played();
    const state = replay({ seed: 1 }, [pick('earn')]);
    const text = JSON.stringify({ saveVersion: 2, state: { ...state, inventory: { coin: 4 } } });

    expect(() => loadSave(story, text)).toThrowError(
      expect.objectContaining({ name: 'SaveError', code: 'incompatible-save' }),
    );
  });
});

describe('checking a book with item maximums', () => {
  const check = (when: unknown, declared: object = items) =>
    checkStory(
      { story: rawStory(market(when), { items: declared }), locales: {} },
      {
        maxStates: 500,
      },
    ).filter(({ code }) =>
      ['invalid-story', 'impossible-quantity', 'exploration-incomplete'].includes(code),
    );

  it('can play through every way of earning and spending, which have no end without one', () => {
    const unbounded = { ...items, coin: { nameKey: 'item.coin' } };

    expect(check(has('coin', 3), unbounded).map(({ code }) => code)).toEqual([
      'exploration-incomplete',
    ]);
    expect(check(has('coin', 3))).toEqual([]);
  });

  it('reports a condition that asks for more than can be carried', () => {
    const findings = check({ type: 'not', condition: has('coin', 4) });

    expect(findings).toContainEqual({
      code: 'impossible-quantity',
      level: 'error',
      location: { path: 'sections.start.choices.2.when.condition' },
      details: { item: 'coin', atLeast: '4', max: '3' },
    });
  });
});
