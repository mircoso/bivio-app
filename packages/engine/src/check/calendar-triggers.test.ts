/** The checker and the thresholds on the calendar. */
import { describe, expect, it } from 'vitest';
import { calendar, choice, choices, ending, rawStory } from '../testing/story';
import { checkStory, reviewStory } from './index';

type Json = Record<string, unknown>;

const at = (day: number, to: string, slot?: string, id = 'bell') => ({
  id,
  atLeast: { day, ...(slot !== undefined && { slot }) },
  to,
});

const story = (sections: Json, triggers: unknown[]) =>
  rawStory(sections, {
    stats: {},
    items: {},
    secrets: {},
    keywords: [],
    calendar: { ...calendar, triggers },
  });

const findings = (sections: Json, triggers: unknown[]) =>
  checkStory({ story: story(sections, triggers), locales: {} })
    .filter(({ code }) => !['missing-base-locale', 'unused-declaration'].includes(code))
    .map(({ code, location }) => `${code} ${location.path}`);

const wait = { effects: [{ type: 'advanceTime' }] };

/** A square where time can be let pass, and a page reached only through a threshold. */
const square = (extra: Json = {}) => ({
  start: choices([choice('wait', 'start', wait), choice('end', 'won')]),
  late: choices([choice('on', 'lost')]),
  won: ending('victory'),
  lost: ending('defeat'),
  ...extra,
});

describe('a threshold on the calendar in the checker', () => {
  it('leads to a section no way does, when its moment can come', () => {
    expect(findings(square(), [at(2, 'late', 'evening')])).toEqual([]);
  });

  it('counts as a way to an ending', () => {
    const sections = {
      start: choices([choice('wait', 'start', wait)]),
      late: choices([choice('on', 'won')]),
      won: ending('victory'),
      lost: ending('defeat'),
    };

    expect(findings(sections, [at(2, 'late')])).not.toContain('no-way-to-ending sections.start');
  });

  it('counts as a way out of the page the way taken leads to', () => {
    // The time is made on the way into `porch`, which only the threshold then leaves.
    const sections = {
      start: choices([choice('knock', 'porch', wait)]),
      porch: choices([choice('again', 'porch')]),
      late: choices([choice('on', 'won')]),
      won: ending('victory'),
    };

    // Its own choice is rightly never open: the reader is already on the way out.
    expect(findings(sections, [at(1, 'late', 'afternoon')])).toEqual([
      'choice-never-available sections.porch.choices.0',
    ]);
  });

  it('is an error when nothing moves the time on', () => {
    const sections = {
      start: choices([choice('end', 'won')]),
      late: choices([choice('on', 'won')]),
      won: ending('victory'),
      lost: ending('defeat'),
    };

    expect(findings(sections, [at(1, 'late', 'evening')])).toEqual(
      expect.arrayContaining(['threshold-never-reached calendar.triggers.0']),
    );
  });

  it('is an error when no game lasts as long', () => {
    // Time can pass once: the third day never comes.
    const sections = {
      start: choices([choice('wait', 'square', wait), choice('end', 'won')]),
      square: choices([choice('end', 'won')]),
      late: choices([choice('on', 'lost')]),
      won: ending('victory'),
      lost: ending('defeat'),
    };

    expect(findings(sections, [at(3, 'late')])).toEqual(
      expect.arrayContaining(['threshold-never-reached calendar.triggers.0']),
    );
  });

  it('is not judged when the exploration stops at its limit', () => {
    const found = checkStory(
      { story: story(square(), [at(3, 'late')]), locales: {} },
      { maxStates: 2 },
    ).map(({ code }) => code);

    expect(found).not.toContain('threshold-never-reached');
  });

  it('cannot send the reader to a fight', () => {
    const sections = square({
      late: {
        type: 'combat',
        textKey: 'section.text',
        enemy: { nameKey: 'enemy.rat', attack: 0, health: 1 },
        victory: { to: 'won' },
        defeat: { to: 'lost' },
      },
    });
    const found = checkStory({
      story: rawStory(sections, {
        stats: {
          health: { nameKey: 'stat.health', initial: 5 },
          skill: { nameKey: 'stat.skill', initial: 7 },
        },
        items: {},
        secrets: {},
        keywords: [],
        combat: {
          attackStat: 'skill',
          healthStat: 'health',
          dice: { count: 1, sides: 6 },
          damageToEnemy: 1,
          damageToPlayer: 1,
        },
        calendar: { ...calendar, triggers: [at(2, 'late')] },
      }),
      locales: {},
    }).map(({ code, location }) => `${code} ${location.path}`);

    expect(found).toContain('trigger-to-combat calendar.triggers.0');
  });

  it('keeps the moments before and after it apart, with nothing else asking for the time', () => {
    const sections = square({
      start: choices([choice('wait', 'start', wait), choice('end', 'won')]),
      late: choices([choice('back', 'start'), choice('quit', 'lost')]),
    });

    expect(findings(sections, [at(3, 'late', 'evening')])).toEqual([]);
  });

  it('is followed by walkthroughs', () => {
    const report = reviewStory({
      story: story(square(), [at(1, 'late', 'evening')]),
      locales: {},
      walkthroughs: {
        walkthroughs: [
          {
            name: 'late',
            actions: ['wait', 'wait', 'continue', 'on'],
            reach: { ending: 'defeat' },
          },
        ],
      },
    }).report;

    expect(report?.walkthroughs).toEqual({ passed: 1, total: 1 });
  });
});
