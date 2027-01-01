/** The engine with its dice given from outside, to get the outcome that is wanted. */
import { applyEffects } from '../effects';
import { createEngineWith, type Engine } from '../engine';
import { rollDice } from '../rng';
import type { Dice, Effect, Story } from '../schema';
import type { Action, GameState } from '../state';

/** Faces of `count` dice adding up to `total`. */
export function faces({ count, sides }: Dice, total: number): number[] {
  let rest = total - count;
  return Array.from({ length: count }, () => {
    const extra = Math.min(rest, sides - 1);
    rest -= extra;
    return 1 + extra;
  });
}

export const lowest = (dice: Dice) => faces(dice, dice.count);
export const highest = (dice: Dice) => faces(dice, dice.count * dice.sides);

export interface RiggedEngine {
  engine: Engine;
  /**
   * The state after an action, with the given faces for its throws, in order. Without them the
   * dice are those of the seed.
   */
  reduce(state: GameState, action: Action, throws?: number[][]): GameState;
}

/** Told of the effects about to be applied to a state, those whose condition fails included. */
export type Watch = (draft: GameState, effects: readonly Effect[]) => void;

export function riggedEngine(story: Story, watch?: Watch): RiggedEngine {
  let queue: number[][] = [];
  const engine = createEngineWith(
    story,
    (state, dice) => {
      const values = queue.shift();
      return values ? { state, values } : rollDice(state, dice);
    },
    watch &&
      ((of, draft, effects) => {
        watch(draft, effects);
        applyEffects(of, draft, effects);
      }),
  );
  return {
    engine,
    reduce: (state, action, throws = []) => {
      queue = [...throws];
      return engine.reduce(state, action);
    },
  };
}
