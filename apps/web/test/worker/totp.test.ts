// @vitest-environment node
/** The codes of an authenticator app, against the values published with the standard. */
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { codeAt, seedOf, STEP_MS, stepOf } from '../../worker/totp';

const ascii = (text: string) => new TextEncoder().encode(text);
/** The secret of the examples in RFC 4226 and RFC 6238. */
const SEED = ascii('12345678901234567890');
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('a code', () => {
  // The last six of the eight digits in the table of appendix B, for SHA-1.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('is the one of RFC 6238 at %s seconds', async (seconds, code) => {
    expect(await codeAt(SEED, Math.floor((seconds * 1000) / STEP_MS))).toBe(code);
  });

  it('is the one of RFC 4226 for each count', async () => {
    const codes = await Promise.all(Array.from({ length: 10 }, (_, step) => codeAt(SEED, step)));

    expect(codes).toEqual(
      '755224 287082 359152 969429 338314 254676 287922 162583 399871 520489'.split(' '),
    );
  });

  it('is the one another implementation makes, over a count that takes more than 32 bits', async () => {
    for (const step of [2 ** 32 - 1, 2 ** 32, 2 ** 32 + 5, 58_000_000]) {
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(step));
      const digest = createHmac('sha1', SEED).update(counter).digest();
      const at = (digest[19] as number) & 15;
      const code = String((digest.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
      expect(await codeAt(SEED, step), String(step)).toBe(code);
    }
  });
});

describe('the time a code is good for', () => {
  const step = 59_000_000;
  const time = step * STEP_MS + 12_345;

  it.each([-1, 0, 1])('takes the code %s steps away, and says which step it is', async (away) => {
    expect(await stepOf(SEED, await codeAt(SEED, step + away), time)).toBe(step + away);
  });

  it.each([-3, -2, 2, 3])('refuses the code %s steps away', async (away) => {
    expect(await stepOf(SEED, await codeAt(SEED, step + away), time)).toBe(0);
  });

  it('changes at the thirty seconds, to the millisecond', async () => {
    const code = await codeAt(SEED, step);

    expect(await stepOf(SEED, code, (step - 1) * STEP_MS)).toBe(step);
    expect(await stepOf(SEED, code, (step - 1) * STEP_MS - 1)).toBe(0);
    expect(await stepOf(SEED, code, (step + 2) * STEP_MS - 1)).toBe(step);
    expect(await stepOf(SEED, code, (step + 2) * STEP_MS)).toBe(0);
  });

  it('takes a code as the app shows it, in two halves', async () => {
    const code = await codeAt(SEED, step);

    expect(await stepOf(SEED, ` ${code.slice(0, 3)} ${code.slice(3)} `, time)).toBe(step);
  });

  it('refuses what is not a code', async () => {
    const code = await codeAt(SEED, step);
    for (const sent of ['', ' ', code.slice(1), `${code}0`, `0${code}`, `${code}\0`, 'abcdef']) {
      expect(await stepOf(SEED, sent, time), JSON.stringify(sent)).toBe(0);
    }
  });
});

describe('the secret, as it is written', () => {
  it.each([
    ['plain', SECRET],
    ['in small letters', SECRET.toLowerCase()],
    ['in groups', SECRET.replace(/(.{4})/g, '$1 ')],
    ['ending with a new line', `${SECRET}\n`],
  ])('is read %s', (_case, written) => {
    expect(seedOf(written)).toEqual(SEED);
  });

  it('is read when the filling at its end is there or not', () => {
    const seed = ascii('seventeen letters');
    expect(seedOf('ONSXMZLOORSWK3RANRSXI5DFOJZQ====')).toEqual(seed);
    expect(seedOf('ONSXMZLOORSWK3RANRSXI5DFOJZQ')).toEqual(seed);
  });

  it.each([
    ['nothing', undefined],
    ['empty', ''],
    ['of spaces', '    '],
    ['with a sign that is not of base32', SECRET.replace('3', '1')],
    ['with a zero', `0${SECRET.slice(1)}`],
    ['filled in the middle', `${SECRET.slice(0, 16)}====${SECRET.slice(16)}`],
    ['of a length no bytes give', `${SECRET}A`],
    ['shorter than 128 bits', SECRET.slice(0, 24)],
    ['an address in its place', `otpauth://totp/x?secret=${SECRET}`],
  ])('is as if it were not set when it is %s', (_case, written) => {
    expect(seedOf(written)).toBeNull();
  });
});
