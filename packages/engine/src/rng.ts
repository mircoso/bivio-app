/** Seeded generator (mulberry32). Its whole state is one unsigned 32-bit integer. */

export interface DiceSpec {
  count: number;
  sides: number;
}

const UINT32_RANGE = 0x1_0000_0000;

export function nextUint32(state: number): { state: number; value: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { state: next, value: (t ^ (t >>> 14)) >>> 0 };
}

/** Uniform faces from 1 to `sides`: raw values from the incomplete last block are drawn again. */
function rollDie(state: number, sides: number): { state: number; value: number } {
  const limit = UINT32_RANGE - (UINT32_RANGE % sides);
  let step = nextUint32(state);
  while (step.value >= limit) {
    step = nextUint32(step.state);
  }
  return { state: step.state, value: (step.value % sides) + 1 };
}

export function rollDice(state: number, dice: DiceSpec): { state: number; values: number[] } {
  const values: number[] = [];
  let current = state;
  for (let i = 0; i < dice.count; i += 1) {
    const die = rollDie(current, dice.sides);
    values.push(die.value);
    current = die.state;
  }
  return { state: current, values };
}
