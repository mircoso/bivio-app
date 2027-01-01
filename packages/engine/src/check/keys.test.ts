/** A state written for a search must be read again as it was. */
import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine';
import { emptyMemory } from '../memory';
import { parseStory } from '../parse';
import {
  randomStory,
  randomStoryInChapters,
  randomStoryWithAdditions,
  randomStoryWithNumbers,
} from '../testing/random-story';
import { abstraction } from './abstraction';
import { writing } from './keys';

/** The steps of each game played, and the games of each book, one after the other. */
const STEPS = 40;
const GAMES = 6;

describe('a state written in a few characters', () => {
  it.each([
    ['plain', randomStory],
    ['with everything a book can have', randomStoryWithAdditions],
    ['in chapters', randomStoryInChapters],
    ['with numbers', (seed: number) => randomStoryWithNumbers(seed, true)],
  ])('is read again as it was, in random stories %s', (_kind, make) => {
    const seen = { ended: 0, pending: 0, fights: 0, served: 0, remembered: 0, states: 0 };
    for (let seed = 1; seed <= 300; seed += 1) {
      const story = parseStory(make(seed));
      const engine = createEngine(story);
      const { write, read } = writing(story);
      for (const forgetting of [true, false]) {
        const forget = abstraction(story, { forgetting });
        let memory = emptyMemory(story.id);
        for (let game = 0; game < GAMES; game += 1) {
          let state = engine.start({ seed: seed + game, memory });
          for (let step = 0; step < STEPS; step += 1) {
            const kept = forget.state(state);
            expect(read(write(kept))).toEqual(kept);
            seen.states += 1;
            seen.ended += Number(kept.status === 'ended');
            seen.pending += Number(kept.pendingSectionId !== null);
            seen.fights += Number(kept.enemyHealth !== null);
            seen.served += Number((kept.servedTriggers ?? []).length > 0);
            seen.remembered += Number(kept.memory.endings.length > 0);
            const actions = engine.actions(state);
            const action = actions[(seed * 7 + step * 5 + game) % Math.max(1, actions.length)];
            if (!action) {
              break;
            }
            state = engine.reduce(
              state,
              action.type === 'answer' ? { type: 'answer', value: 'x' } : action,
            );
          }
          memory = state.memory;
        }
      }
    }
    expect(seen.states).toBeGreaterThan(5000);
    expect(seen.ended).toBeGreaterThan(0);
    expect(seen.remembered).toBeGreaterThan(0);
    if (make === randomStoryWithAdditions) {
      expect(seen.pending).toBeGreaterThan(0);
      expect(seen.fights).toBeGreaterThan(0);
      expect(seen.served).toBeGreaterThan(0);
    }
  });
});
