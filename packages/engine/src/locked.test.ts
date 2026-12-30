/** What a locked choice tells the reader must not give away what they have not found. */
import { describe, expect, it } from 'vitest';
import { emptyMemory } from './memory';
import type { GameMemory } from './state';
import { engineFor } from './testing/engine';
import { calendar, choice, choices, ending } from './testing/story';

const stats = {
  money: { nameKey: 'stat.money', initial: 0 },
  suspicion: { nameKey: 'stat.suspicion', initial: 0, hidden: true },
};

function viewOf(when: unknown, memory: Partial<GameMemory> = {}) {
  const engine = engineFor(
    {
      start: choices([
        choice('guarded', 'end', { when, lockedTextKey: 'locked.why' }),
        choice('wait', 'start'),
      ]),
      cellar: ending('defeat'),
      end: ending('victory'),
    },
    { stats, calendar },
  );
  const state = engine.start({
    seed: 1,
    memory: { ...emptyMemory('sample'), ...memory },
  });
  return engine.choices(state)[0];
}

const locked = {
  id: 'guarded',
  textKey: 'choice.guarded',
  available: false,
  lockedTextKey: 'locked.why',
};
const money = { type: 'stat', stat: 'money', atLeast: 1 };
const lamp = { type: 'item', item: 'lamp', atLeast: 1 };
const suspicion = { type: 'stat', stat: 'suspicion', atLeast: 1 };
const notYet = (condition: unknown) => ({ type: 'not', condition });

describe('the requirement of a locked choice', () => {
  it.each([
    ['a stat the reader sees', money],
    ['an item', lamp],
    ['a day', { type: 'day', atLeast: 2 }],
    ['a time of day', { type: 'timeSlot', slot: 'evening' }],
    ['a number of endings', { type: 'endingsReached', atLeast: 1 }],
    ['a combination of those', { type: 'all', of: [money, { type: 'any', of: [lamp] }] }],
  ])('is given when it is made of %s', (_label, when) => {
    expect(viewOf(when)).toEqual({ ...locked, requirement: when });
  });

  it.each([
    ['a hidden stat', suspicion],
    ['a keyword, which is internal', { type: 'keyword', keyword: 'warned' }],
    ['a secret not discovered', { type: 'secretDiscovered', secret: 'map' }],
    ['an ending not reached', { type: 'endingReached', ending: 'defeat' }],
    ['the last ending, not reached', { type: 'lastEnding', ending: 'defeat' }],
    ['a section never visited', { type: 'visited', section: 'cellar' }],
    ['a hidden part inside a combination', { type: 'all', of: [money, suspicion] }],
    ['a hidden part inside a negation', notYet({ type: 'any', of: [suspicion, notYet(money)] })],
  ])('is withheld when it involves %s', (_label, when) => {
    expect(viewOf(when)).toEqual(locked);
  });

  it.each([
    [
      'a secret already discovered',
      notYet({ type: 'secretDiscovered', secret: 'map' }),
      { secrets: ['map'] },
    ],
    [
      'an ending already reached',
      { type: 'all', of: [{ type: 'endingReached', ending: 'defeat' }, money] },
      { endings: ['defeat'] },
    ],
    [
      'a known ending that is not the last',
      { type: 'lastEnding', ending: 'defeat' },
      { endings: ['defeat', 'victory'] },
    ],
    [
      'a section visited in an earlier run',
      // `visited` is about this run: unmet here, though the reader has seen the section.
      { type: 'visited', section: 'cellar' },
      { visited: ['cellar'] },
    ],
  ])('may name %s', (_label, when, memory) => {
    expect(viewOf(when, memory)).toEqual({ ...locked, requirement: when });
  });
});

describe('items in a requirement', () => {
  it('are named even when the reader has never carried them: hiding takes `ifLocked`', () => {
    const view = viewOf({ type: 'item', item: 'potion', atLeast: 2 });

    expect(view?.requirement).toEqual({ type: 'item', item: 'potion', atLeast: 2 });
  });
});
