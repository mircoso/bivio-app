/** What is put in the texts of a book: answers, the words for a missing one, and numbers. */
import { describe, expect, it } from 'vitest';
import { loadSave, serializeSave } from './save';
import { engineFor, pick } from './testing/engine';
import { choice, choices, ending } from './testing/story';
import { fillPlaceholders, textValues } from './text';

const words: Record<string, string> = { 'name.nobody': 'straniero {stat:money}' };
const say = (key: string) => words[key] ?? '';

const engine = engineFor(
  {
    start: { type: 'input', textKey: 't', variable: 'name', next: { to: 'inn' } },
    inn: choices([
      choice('pay', 'inn', { effects: [{ type: 'changeStat', stat: 'money', by: -7 }] }),
      choice('rename', 'start'),
      choice('leave', 'end'),
    ]),
    end: ending('victory'),
  },
  {
    stats: { money: { nameKey: 't', initial: 5, min: -20 } },
    variables: { name: { fallbackKey: 'name.nobody' } },
  },
);
const text = (said: string, answer: string, ...moves: string[]) => {
  const state = engine.replay({ seed: 1 }, [{ type: 'answer', value: answer }, ...moves.map(pick)]);
  return fillPlaceholders(said, textValues(engine.story, state, say));
};

describe('the values in a text', () => {
  it('are the numbers of the game as they are now', () => {
    expect(text('Ti restano {stat:money} lire.', 'Ada')).toBe('Ti restano 5 lire.');
    expect(text('Ti restano {stat:money} lire.', 'Ada', 'pay')).toBe('Ti restano -2 lire.');
  });

  it('are left as they are written when nothing has that name', () => {
    expect(text('{stat:gold} {stat:} {stat: money} {toString}', 'Ada')).toBe(
      '{stat:gold} {stat:} {stat: money} {toString}',
    );
  });

  it('are never read again as if the author had written them', () => {
    expect(text('{name}', '{stat:money}')).toBe('{stat:money}');
    expect(text('{name}', '')).toBe('straniero {stat:money}');
  });
});

describe('an answer that may be left out', () => {
  it('is replaced by the words of the book, and may be given later', () => {
    expect(text('Entra, {name}.', 'Ada')).toBe('Entra, Ada.');
    expect(text('Entra, {name}.', '   ')).toBe('Entra, straniero {stat:money}.');

    const named = engine.replay({ seed: 1 }, [
      { type: 'answer', value: 'Ada' },
      pick('rename'),
      { type: 'answer', value: '' },
    ]);
    expect(named.variables).toEqual({});
  });

  it('is offered as such, and leaves a save that can be read', () => {
    const start = engine.start({ seed: 1 });
    expect(engine.actions(start)).toEqual([
      { type: 'answer', variable: 'name', maxLength: 40, optional: true },
    ]);
    const unnamed = engine.reduce(start, { type: 'answer', value: '' });

    expect(loadSave(engine.story, serializeSave(unnamed))).toEqual(unnamed);
  });

  it('is still refused when it cannot be read', () => {
    const start = engine.start({ seed: 1 });
    for (const value of ['a\nb', 'x'.repeat(41)]) {
      expect(() => engine.reduce(start, { type: 'answer', value })).toThrow(
        expect.objectContaining({ code: 'invalid-answer' }) as Error,
      );
    }
  });
});

describe('a stat that does not show its maximum', () => {
  const made = (stat: Record<string, unknown>) => () =>
    engineFor(
      { start: choices([choice('go', 'end')]), end: ending('victory') },
      { stats: { money: { nameKey: 't', initial: 5, ...stat } } },
    ).story.stats.money;

  it('says so, and must have one', () => {
    expect(made({ max: 500, hideMax: true })()?.hideMax).toBe(true);
    expect(made({ max: 500 })()).not.toHaveProperty('hideMax');
    expect(made({ hideMax: true })).toThrow();
  });
});
