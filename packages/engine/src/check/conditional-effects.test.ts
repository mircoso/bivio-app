/** The checker and the conditions on effects. */
import { describe, expect, it } from 'vitest';
import { calendar, choice, choices, ending, rawStory } from '../testing/story';
import { checkStory } from './index';

type Json = Record<string, unknown>;

const findings = (sections: Json, extra: Json = {}) =>
  checkStory({ story: rawStory(sections, { secrets: {}, ...extra }), locales: {} })
    .filter(({ code }) => !['missing-base-locale', 'unused-declaration'].includes(code))
    .map(({ code, location }) => `${code} ${location.path}`);

const all = (sections: Json, extra: Json = {}) =>
  checkStory({ story: rawStory(sections, { secrets: {}, ...extra }), locales: {} }).map(
    ({ code, location }) => `${code} ${location.path}`,
  );

const lamp = { type: 'item', item: 'lamp' };
const give = (when: unknown) => ({ effects: [{ type: 'addItem', item: 'lamp', when }] });

/** `start` leads through `room`, where the effect gives the lamp if `when` holds, to the door. */
const through = (when: unknown, before: unknown[] = []) => ({
  start: choices([choice('go', 'room', { effects: before })]),
  room: choices([choice('search', 'hall', give(when))]),
  hall: choices([choice('open', 'won', { when: lamp }), choice('leave', 'lost')]),
  won: ending('victory'),
  lost: ending('defeat'),
});

describe('exploring a story with conditions on effects', () => {
  it.each([
    [
      'a stat',
      { type: 'stat', stat: 'money', atLeast: 6 },
      { type: 'changeStat', stat: 'money', by: 1 },
    ],
    [
      'a keyword',
      { type: 'keyword', keyword: 'warned' },
      { type: 'addKeyword', keyword: 'warned' },
    ],
    ['an item', { type: 'item', item: 'potion' }, { type: 'addItem', item: 'potion' }],
    ['the time', { type: 'timeSlot', slot: 'afternoon' }, { type: 'advanceTime' }],
    ['a place', { type: 'visited', section: 'room' }, { type: 'changeStat', stat: 'money', by: 0 }],
  ])('remembers %s that only an effect asks about', (_label, when, before) => {
    expect(findings(through(when, [before]), { calendar })).toEqual([]);
  });

  it('remembers what an effect on entry asks about', () => {
    const sections = {
      start: choices([
        choice('note', 'mid', { effects: [{ type: 'addKeyword', keyword: 'warned' }] }),
        choice('go', 'mid'),
      ]),
      mid: choices([choice('on', 'hall')]),
      hall: choices([choice('open', 'won', { when: lamp }), choice('leave', 'lost')], {
        onEnter: [{ type: 'addItem', item: 'lamp', when: { type: 'keyword', keyword: 'warned' } }],
      }),
      won: ending('victory'),
      lost: ending('defeat'),
    };

    expect(findings(sections)).toEqual([]);
  });

  it('still reports what an effect can never give', () => {
    const never = { type: 'keyword', keyword: 'warned' };

    expect(findings(through(never))).toEqual([
      'choice-never-available sections.hall.choices.0',
      'section-never-entered sections.won',
    ]);
  });
});

describe('the static rules and the conditions on effects', () => {
  it('counts a declaration read only by an effect as used', () => {
    const found = all(through({ type: 'keyword', keyword: 'warned' }), {
      stats: {},
      items: { lamp: { nameKey: 'item.lamp' } },
    });

    expect(found).not.toContain('unused-declaration keywords.warned');
  });

  it('checks the ranges and quantities asked by an effect', () => {
    const sections = through({
      type: 'all',
      of: [
        { type: 'stat', stat: 'money', atLeast: 3, atMost: 2 },
        { type: 'item', item: 'potion', atLeast: 3 },
      ],
    });
    const items = { lamp: { nameKey: 'item.lamp' }, potion: { nameKey: 'item.potion', max: 2 } };

    expect(all(sections, { items })).toEqual(
      expect.arrayContaining([
        'impossible-interval sections.room.choices.0.effects.0.when.of.0',
        'impossible-quantity sections.room.choices.0.effects.0.when.of.1',
      ]),
    );
  });

  it('does not rely on an effect with a condition to leave a threshold behind', () => {
    const money = {
      nameKey: 'stat.money',
      initial: 1,
      triggers: [{ atMost: 0, to: 'broke' }],
    };
    const restore = (when?: unknown) => ({
      start: choices([
        choice('spend', 'shop', { effects: [{ type: 'setStat', stat: 'money', value: 0 }] }),
      ]),
      shop: choices([choice('leave', 'won')]),
      broke: choices([choice('beg', 'shop')], {
        onEnter: [
          { type: 'setStat', stat: 'money', value: 2, ...(when !== undefined && { when }) },
        ],
      }),
      won: ending('victory'),
    });
    const stats = { money };
    const lacking = { type: 'not', condition: { type: 'keyword', keyword: 'warned' } };

    expect(findings(restore(), { stats })).toEqual([]);
    expect(findings(restore(lacking), { stats })).toEqual([
      'trigger-not-restoring stats.money.triggers.0',
    ]);
  });
});
