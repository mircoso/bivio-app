// @vitest-environment node
/** The QR code of the enrolment: a phone must be able to read what is drawn. */
import { describe, expect, it } from 'vitest';
import { drawn, DRAWN, LONGEST, qrOf } from '../scripts/qr';

const TEXT =
  'otpauth://totp/Bivio:moderazione?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Bivio';

/**
 * The same text at the same size and level, made by another program (qrcode-generator 2.0.4), a row
 * for each number. Of the eight patterns that any reader takes it chose the one numbered 4: the two
 * programs do not weigh them in the same way. Its squares, read back from the drawing by jsQR, gave the text.
 */
const MADE_ELSEWHERE = `
  1fd0d2727f 1053e78141 17594da65d 175d1d9f5d 174d0e4b5d 105c1a4441 1fd555557f
  00068ed400 19c5a2522f 0110fd4f1a 01c421e6dc 1209789424 1062e042c7 17a1328f16
  1a63f92a6c 05228f875c 1bc99f526d 0204f68b94 0978246bd8 128d7bd1ce 0a7eea73f5
  1a813e4f1e 01f3f8f670 01369e973e 11f58b50e7 1d9cd20b3e 03f4202740 05256fb145
  1b4af955fe 0015220318 1fcff1a55c 105e9f8514 175d9b69f7 1744f2cecf 174c2c7de0
  10596df606 1fd6cb5a5f
`;

const rowsOf = (grid: boolean[][]) =>
  grid.map((row) =>
    BigInt(`0b${row.map(Number).join('')}`)
      .toString(16)
      .padStart(10, '0'),
  );

describe('the QR code', () => {
  it('is the one another program makes, square by square', () => {
    expect(rowsOf(qrOf(TEXT, 4))).toEqual(MADE_ELSEWHERE.trim().split(/\s+/));
  });

  it('has one of the eight patterns when none is asked for', () => {
    const all = Array.from({ length: 8 }, (_, mask) => qrOf(TEXT, mask));

    expect(new Set(all.map((grid) => rowsOf(grid).join())).size).toBe(8);
    expect(all).toContainEqual(qrOf(TEXT));
  });

  it('holds as much as it can, and refuses more rather than leave a piece out', () => {
    expect(qrOf('a'.repeat(LONGEST))).toHaveLength(37);
    expect(() => qrOf('a'.repeat(LONGEST + 1))).toThrow('Too long');
    // It is bytes that count.
    expect(() => qrOf('é'.repeat(LONGEST / 2 + 1))).toThrow('Too long');
  });

  it('does not say what it holds when it refuses', () => {
    expect(() => qrOf(TEXT.repeat(2))).toThrow(/^Too long for the QR code: \d+ bytes$/);
  });
});

describe('the drawing', () => {
  const lines = drawn(qrOf(TEXT)).split('\n');
  // eslint-disable-next-line no-control-regex
  const plain = lines.map((line) => line.replace(/\u001b\[[\d;]*m/g, ''));

  it('is black on white whatever the colours of the terminal are, line by line', () => {
    for (const line of lines) {
      expect(line.startsWith('\u001b[38;5;16;48;5;231m')).toBe(true);
      expect(line.endsWith('\u001b[0m')).toBe(true);
    }
  });

  it('takes the room it says, with the light border a reader needs', () => {
    expect(plain).toHaveLength(DRAWN.rows);
    for (const line of plain) {
      expect(line).toHaveLength(DRAWN.columns);
      expect(line).toMatch(/^ {4}.* {4}$/);
    }
    expect((plain[0] as string) + (plain[1] as string)).toMatch(/^ +$/);
    expect(plain.at(-1)).toMatch(/^[ ]+$/);
  });

  it('has every square in its place', () => {
    const square = (row: number, column: number) => {
      const sign = plain[Math.floor((row + 4) / 2)]?.[column + 4];
      return sign === '█' || sign === (row % 2 === 0 ? '▀' : '▄');
    };
    const read = Array.from({ length: 37 }, (_, row) =>
      Array.from({ length: 37 }, (_, column) => square(row, column)),
    );
    expect(read).toEqual(qrOf(TEXT));
  });
});
