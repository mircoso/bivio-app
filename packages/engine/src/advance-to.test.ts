/** The effect that moves the time on to a given day and slot: the rules are on `effect`. */
import { describe, expect, it } from 'vitest';
import { StoryFormatError } from './errors';
import type { GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, ending } from './testing/story';

const to = (day: number, slot?: string, extra: Record<string, unknown> = {}) => ({
  effects: [{ type: 'advanceTo', day, ...(slot !== undefined && { slot }), ...extra }],
});
const at = (id: string, day: number, target: string, slot?: string) => ({
  id,
  atLeast: { day, ...(slot !== undefined && { slot }) },
  to: target,
});

const town = (triggers: unknown[] = [], ways: unknown[] = []) =>
  engineFor(
    {
      start: choices([
        choice('friday', 'start', to(5, 'evening')),
        choice('tuesday', 'start', to(2)),
        choice('wait', 'start', { effects: [{ type: 'advanceTime' }] }),
        choice('end', 'won'),
        ...ways,
      ]),
      bell: choices([choice('on', 'start')]),
      horn: choices([choice('on', 'start')]),
      won: ending('victory'),
    },
    { calendar: { ...calendar, triggers } },
  );

const time = ({ calendar: now }: GameState) => [now?.day, now?.slot];

describe('going on to a moment of the calendar', () => {
  it('comes to it from whatever day it is', () => {
    const engine = town();

    expect(time(engine.replay({ seed: 1 }, [pick('friday')]))).toEqual([5, 2]);
    expect(time(engine.replay({ seed: 1 }, [pick('wait'), pick('friday')]))).toEqual([5, 2]);
  });

  it('comes to the first slot of the day when it names none', () => {
    expect(time(town().replay({ seed: 1 }, [pick('wait'), pick('tuesday')]))).toEqual([2, 0]);
  });

  it('never goes back, nor moves within a day already further on', () => {
    const engine = town([], [choice('noon', 'start', to(5, 'afternoon'))]);
    const friday = engine.replay({ seed: 1 }, [pick('friday')]);

    expect(time(engine.reduce(friday, pick('tuesday')))).toEqual([5, 2]);
    expect(time(engine.reduce(friday, pick('noon')))).toEqual([5, 2]);
    expect(time(engine.reduce(friday, pick('friday')))).toEqual([5, 2]);
  });

  it('may depend on a condition, as any effect', () => {
    const late = { when: { type: 'day', atLeast: 2 } };
    const engine = town([], [choice('maybe', 'start', to(9, 'morning', late))]);

    expect(time(engine.replay({ seed: 1 }, [pick('maybe')]))).toEqual([1, 0]);
    expect(time(engine.replay({ seed: 1 }, [pick('tuesday'), pick('maybe')]))).toEqual([9, 0]);
  });

  it('serves the thresholds it goes past in the order they are declared', () => {
    // Declared against the order of time: it is the declaration that counts.
    const engine = town([at('later', 3, 'horn'), at('sooner', 2, 'bell')]);

    const first = engine.replay({ seed: 1 }, [pick('friday')]);
    expect(first.pendingSectionId).toBe('horn');
    const second = engine.reduce(first, { type: 'continue' });
    expect([second.sectionId, second.pendingSectionId]).toEqual(['horn', 'bell']);
    const third = engine.reduce(second, { type: 'continue' });
    expect([third.sectionId, third.pendingSectionId]).toEqual(['bell', null]);
    expect(third.servedTriggers).toEqual(['later', 'sooner']);
  });

  it.each([
    ['a book without a calendar', { calendar: undefined }, to(2), 'declares no calendar'],
    ['a slot the calendar does not have', { calendar }, to(2, 'noon'), 'Unknown time slot "noon"'],
  ])('is refused in %s', (_label, overrides, extra, message) => {
    const make = () =>
      engineFor(
        { start: choices([choice('go', 'end', extra)]), end: ending('victory') },
        overrides,
      );

    expect(make).toThrow(StoryFormatError);
    expect(make).toThrow(
      expect.objectContaining({
        issues: [expect.objectContaining({ message: expect.stringContaining(message) as string })],
      }) as Error,
    );
  });
});

describe('the names and the date of the days', () => {
  const made = (more: Record<string, unknown>) =>
    engineFor(
      { start: choices([choice('go', 'end')]), end: ending('victory') },
      { calendar: { ...calendar, ...more } },
    ).story.calendar;

  it('are optional', () => {
    expect(made({})).not.toHaveProperty('dayNames');
    expect(made({ dayNames: ['day.mon'], startDate: '1912-09-27' })).toMatchObject({
      dayNames: ['day.mon'],
      startDate: '1912-09-27',
    });
  });

  it('are refused when there is no such day, or no name', () => {
    expect(() => made({ startDate: '2026-02-30' })).toThrow(StoryFormatError);
    expect(() => made({ startDate: '12 October' })).toThrow(StoryFormatError);
    expect(() => made({ dayNames: [] })).toThrow(StoryFormatError);
  });
});
