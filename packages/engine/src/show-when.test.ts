/** A choice hidden for one reason and closed for another. */
import { describe, expect, it } from 'vitest';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, ending } from './testing/story';

const friday = { type: 'day', atLeast: 2 };
const money = { type: 'stat', stat: 'money', atLeast: 8 };
const wait = { effects: [{ type: 'advanceTime', slots: 3 }] };
const earn = { effects: [{ type: 'changeStat', stat: 'money', by: 3 }] };

const station = (train: Record<string, unknown>) =>
  engineFor(
    {
      start: choices([
        choice('train', 'end', train),
        choice('wait', 'start', wait),
        choice('earn', 'start', earn),
      ]),
      end: ending('victory'),
    },
    { calendar },
  );

const train = { showWhen: friday, when: money, lockedTextKey: 'locked.money' };

describe('a choice with a condition to be seen and one to be open', () => {
  it('is not there until the first holds, whatever the second says', () => {
    const engine = station(train);
    const rich = engine.replay({ seed: 1 }, [pick('earn')]);

    for (const state of [engine.start({ seed: 1 }), rich]) {
      expect(engine.choices(state).map(({ id }) => id)).toEqual(['wait', 'earn']);
      expect(engine.actions(state)).not.toContainEqual(pick('train'));
      expect(() => engine.reduce(state, pick('train'))).toThrow(
        expect.objectContaining({ code: 'choice-locked' }) as Error,
      );
    }
  });

  it('is then seen closed, with what it asks for, and opens with the second', () => {
    const engine = station(train);
    const poor = engine.replay({ seed: 1 }, [pick('wait')]);

    expect(engine.choices(poor)[0]).toEqual({
      id: 'train',
      textKey: 'choice.train',
      available: false,
      lockedTextKey: 'locked.money',
      requirement: money,
    });
    const rich = engine.reduce(poor, pick('earn'));
    expect(engine.choices(rich)[0]).toMatchObject({ id: 'train', available: true });
    expect(engine.reduce(rich, pick('train')).status).toBe('ended');
  });

  it('is open as soon as it is seen when it asks for nothing else', () => {
    const engine = station({ showWhen: friday });

    expect(engine.choices(engine.start({ seed: 1 }))).toHaveLength(2);
    expect(engine.choices(engine.replay({ seed: 1 }, [pick('wait')]))[0]).toMatchObject({
      id: 'train',
      available: true,
    });
  });

  it('may ask whether the place is new, which the game then remembers', () => {
    const engine = station({ showWhen: { type: 'firstVisit' } });
    const first = engine.start({ seed: 1 });

    expect(engine.choices(first)).toHaveLength(3);
    expect(engine.choices(engine.reduce(first, pick('earn')))).toHaveLength(2);
  });

  it('is refused when its condition names what the story does not have', () => {
    expect(() => station({ showWhen: { type: 'keyword', keyword: 'ghost' } })).toThrow(
      expect.objectContaining({
        issues: [
          {
            path: 'sections.start.choices.0.showWhen.keyword',
            message: 'Unknown keyword "ghost"',
          },
        ],
      }) as Error,
    );
  });
});
