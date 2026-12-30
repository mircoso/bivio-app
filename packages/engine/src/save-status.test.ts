import { describe, expect, it } from 'vitest';
import { isEndedSave } from './save-status';
import { serializeSave } from './save';
import { createEngine } from './engine';
import { parseStory } from './parse';
import { choice, choices, ending, rawStory } from './testing/story';

const engine = createEngine(
  parseStory(rawStory({ start: choices([choice('go', 'end')]), end: ending('victory') })),
);

describe('whether a saved game is over, told without the book', () => {
  it('is not while the game is being played', () => {
    expect(isEndedSave(serializeSave(engine.start({ seed: 1 })))).toBe(false);
  });

  it('is once an ending has been reached', () => {
    const state = engine.reduce(engine.start({ seed: 1 }), { type: 'choose', choice: 'go' });

    expect(state.status).toBe('ended');
    expect(isEndedSave(serializeSave(state))).toBe(true);
  });

  // A game that cannot be read is still a game to go back to.
  it.each(['', 'not json', 'null', '{}', '{"state":null}', '{"state":{"status":"paused"}}'])(
    'takes %j as not over',
    (text) => {
      expect(isEndedSave(text)).toBe(false);
    },
  );
});
