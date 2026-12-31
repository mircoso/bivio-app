/**
 * A QR code drawn in the terminal. It is made here, of the one size that is needed, because what it
 * holds is a secret: no code of others is given it.
 *
 * Version 5 at level L (ISO/IEC 18004): 37 squares a side, up to 106 bytes in one block.
 */

const SIZE = 37;
const DATA = 108;
const CORRECTION = 26;
/** What goes before and after the text: how it is written and how long it is, and the end. */
export const LONGEST = DATA - 2;

type Grid = boolean[][];

/** The field of 256 elements the correction is worked out in. */
const powers: number[] = [];
for (let value = 1; powers.length < 255;) {
  powers.push(value);
  value = value << 1 > 255 ? (value << 1) ^ 0x11d : value << 1;
}
const times = (one: number, other: number) =>
  one === 0 || other === 0
    ? 0
    : (powers[(powers.indexOf(one) + powers.indexOf(other)) % 255] as number);

/** The remainder of what is written, which lets a reader mend what it has misread. */
function correctionOf(data: readonly number[]): number[] {
  let divisor = [1];
  for (let root = 0; root < CORRECTION; root += 1) {
    const by = powers[root] as number;
    divisor = [...divisor, 0].map((value, at) => value ^ times(divisor[at - 1] ?? 0, by));
  }
  const rest = [...data, ...Array<number>(CORRECTION).fill(0)];
  for (let at = 0; at < data.length; at += 1) {
    const first = rest[at] as number;
    divisor.forEach((value, index) => {
      rest[at + index] = (rest[at + index] as number) ^ times(value, first);
    });
  }
  return rest.slice(data.length);
}

function bitsOf(text: string): boolean[] {
  const bytes = Array.from(new TextEncoder().encode(text));
  if (bytes.length > LONGEST) {
    throw new Error(`Too long for the QR code: ${bytes.length} bytes`);
  }
  const bits: boolean[] = [];
  const put = (value: number, length: number) => {
    for (let bit = length - 1; bit >= 0; bit -= 1) {
      bits.push(((value >> bit) & 1) === 1);
    }
  };
  put(0b0100, 4);
  put(bytes.length, 8);
  bytes.forEach((byte) => put(byte, 8));
  put(0, 4);
  for (let filler = 0xec; bits.length < DATA * 8; filler ^= 0xec ^ 0x11) {
    put(filler, 8);
  }
  const data = Array.from({ length: DATA }, (_, at) =>
    bits.slice(at * 8, at * 8 + 8).reduce((value, bit) => value * 2 + Number(bit), 0),
  );
  correctionOf(data).forEach((byte) => put(byte, 8));
  return bits;
}

const MASKS: ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

/** What is always the same, for a reader to find its way; `taken` is where nothing else goes. */
function frame(): { grid: Grid; taken: Grid } {
  const empty = (): Grid => Array.from({ length: SIZE }, () => Array<boolean>(SIZE).fill(false));
  const grid = empty();
  const taken = empty();
  const put = (row: number, column: number, dark: boolean) => {
    if (row >= 0 && row < SIZE && column >= 0 && column < SIZE) {
      (grid[row] as boolean[])[column] = dark;
      (taken[row] as boolean[])[column] = true;
    }
  };
  for (let at = 0; at < SIZE; at += 1) {
    put(6, at, at % 2 === 0);
    put(at, 6, at % 2 === 0);
  }
  /** Squares one inside the other, dark but for the rings named. */
  const rings = (row: number, column: number, reach: number, light: readonly number[]) => {
    for (let down = -reach; down <= reach; down += 1) {
      for (let right = -reach; right <= reach; right += 1) {
        const ring = Math.max(Math.abs(down), Math.abs(right));
        put(row + down, column + right, !light.includes(ring));
      }
    }
  };
  for (const [row, column] of [
    [3, 3],
    [3, SIZE - 4],
    [SIZE - 4, 3],
  ] as const) {
    rings(row, column, 4, [2, 4]);
  }
  rings(SIZE - 7, SIZE - 7, 2, [1]);
  put(SIZE - 8, 8, true);
  return { grid, taken };
}

/** Level and mask, twice, in the places kept for them beside the three corners. */
function format(mask: number): [row: number, column: number, dark: boolean][] {
  const value = (0b01 << 3) | mask;
  let rest = value << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rest >> bit) & 1) {
      rest ^= 0x537 << (bit - 10);
    }
  }
  const bits = ((value << 10) | rest) ^ 0x5412;
  return Array.from({ length: 15 }, (_, bit) => {
    const dark = ((bits >> bit) & 1) === 1;
    // Down and to the left around the first corner, skipping the line of the timing.
    const near = bit < 6 ? bit : bit < 8 ? bit + 1 : 0;
    const first: [number, number] = bit < 8 ? [near, 8] : [8, bit === 8 ? 7 : 14 - bit];
    const second: [number, number] = bit < 8 ? [8, SIZE - 1 - bit] : [SIZE - 15 + bit, 8];
    return [
      [...first, dark],
      [...second, dark],
    ] as [number, number, boolean][];
  }).flat();
}

/** How hard it would be to read: what looks like something else, and long stretches of one colour. */
function penalty(grid: Grid): number {
  let sum = 0;
  const across = Array.from({ length: SIZE }, (_, at) => grid.map((row) => row[at] as boolean));
  for (const line of [...grid, ...across]) {
    const signs = line.map(Number).join('');
    for (const [run] of signs.matchAll(/0{5,}|1{5,}/g)) {
      sum += run.length - 2;
    }
    for (let at = 0; at + 11 <= SIZE; at += 1) {
      if (['10111010000', '00001011101'].includes(signs.slice(at, at + 11))) {
        sum += 40;
      }
    }
  }
  for (let row = 1; row < SIZE; row += 1) {
    for (let column = 1; column < SIZE; column += 1) {
      const dark = grid[row]?.[column];
      if (
        dark === grid[row]?.[column - 1] &&
        dark === grid[row - 1]?.[column] &&
        dark === grid[row - 1]?.[column - 1]
      ) {
        sum += 3;
      }
    }
  }
  const dark = grid.flat().filter(Boolean).length;
  return sum + 10 * Math.floor(Math.abs((dark * 100) / SIZE ** 2 - 50) / 5);
}

/** The squares of the code, dark ones true; the mask is the one that reads best unless it is given. */
export function qrOf(text: string, asked?: number): Grid {
  const bits = bitsOf(text);
  const { grid: fixed, taken } = frame();
  format(0).forEach(([row, column]) => ((taken[row] as boolean[])[column] = true));

  const masked = (mask: number): Grid => {
    const grid = fixed.map((row) => [...row]);
    let next = 0;
    // Two columns at a time from the right, up and down in turn, the line of the timing aside.
    for (let right = SIZE - 1, up = true; right > 0; right -= 2, up = !up) {
      if (right === 6) {
        right -= 1;
      }
      for (let step = 0; step < SIZE; step += 1) {
        const row = up ? SIZE - 1 - step : step;
        for (const column of [right, right - 1]) {
          if (!taken[row]?.[column]) {
            // What is left at the end is light.
            const bit = bits[next] ?? false;
            next += 1;
            const flips = (MASKS[mask] as (typeof MASKS)[number])(row, column);
            (grid[row] as boolean[])[column] = bit !== flips;
          }
        }
      }
    }
    for (const [row, column, dark] of format(mask)) {
      (grid[row] as boolean[])[column] = dark;
    }
    return grid;
  };

  if (asked !== undefined) {
    return masked(asked);
  }
  const all = MASKS.map((_, mask) => masked(mask));
  const costs = all.map(penalty);
  return all[costs.indexOf(Math.min(...costs))] as Grid;
}

/** The light border without which a phone does not find it. */
const MARGIN = 4;
/** Black on white whatever the colours of the terminal are, and those back at the end of a line. */
const [ON, OFF] = ['\u001b[38;5;16;48;5;231m', '\u001b[0m'];

/** How much of the terminal a drawing takes. */
export const DRAWN = {
  columns: SIZE + 2 * MARGIN,
  rows: Math.ceil((SIZE + 2 * MARGIN) / 2),
};

/** The code for a terminal: a sign is one square wide and two high, so that they come out square. */
export function drawn(grid: Grid): string {
  const dark = (row: number, column: number) => grid[row - MARGIN]?.[column - MARGIN] ?? false;
  return Array.from({ length: DRAWN.rows }, (_, line) => {
    const signs = Array.from({ length: DRAWN.columns }, (_, column) => {
      const [top, bottom] = [dark(line * 2, column), dark(line * 2 + 1, column)];
      return top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' ';
    });
    return ON + signs.join('') + OFF;
  }).join('\n');
}
