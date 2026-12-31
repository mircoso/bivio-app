/**
 * The codes of an authenticator app (RFC 6238: SHA-1, six digits, thirty seconds, which is what all
 * of them make), for the worker and for the command that sets them up (`scripts/enroll.ts`).
 */
import { bytes, equalBytes } from './bytes.ts';

export const STEP_MS = 30_000;
/** How many steps the clock of the phone may be behind or ahead. */
const AWAY = 1;
const DIGITS = 6;
/** The least the standard allows (RFC 4226, 4). */
const SHORTEST_BYTES = 16;
export const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** The secret written in base32, as it is kept and as the apps take it; null when it is not one. */
export function seedOf(written: string | undefined): Uint8Array<ArrayBuffer> | null {
  const signs = (written ?? '').replace(/\s/g, '').replace(/=+$/, '').toUpperCase();
  const seed = new Uint8Array(Math.floor((signs.length * 5) / 8));
  // What is left over is less than a sign, or a sign too many or too few was written.
  if (/[^A-Z2-7]/.test(signs) || (signs.length * 5) % 8 >= 5 || seed.length < SHORTEST_BYTES) {
    return null;
  }
  Array.from(signs).forEach((sign, index) => {
    const value = BASE32.indexOf(sign);
    for (let bit = 0; bit < 5; bit += 1) {
      const at = index * 5 + bit;
      if (at >> 3 < seed.length) {
        seed[at >> 3] = (seed[at >> 3] as number) | (((value >> (4 - bit)) & 1) << (7 - (at & 7)));
      }
    }
  });
  return seed;
}

/** The code of a step: the half minutes since 1970. */
export async function codeAt(seed: Uint8Array<ArrayBuffer>, step: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', seed, { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign',
  ]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const digest = new DataView(await crypto.subtle.sign('HMAC', key, counter));
  const number = digest.getUint32(digest.getUint8(19) & 15) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Which step a code is of, among those it may be of now; 0 when it is not good. It takes the same
 * work whatever has been sent.
 */
export async function stepOf(
  seed: Uint8Array<ArrayBuffer>,
  sent: string,
  time: number,
): Promise<number> {
  // The apps show it in two halves.
  const code = bytes(sent.replace(/\s/g, ''));
  const now = Math.floor(time / STEP_MS);
  const steps = Array.from({ length: 2 * AWAY + 1 }, (_, index) => now - AWAY + index);
  const right = await Promise.all(steps.map((step) => codeAt(seed, step)));
  return steps.reduce(
    (found, step, index) => (equalBytes(bytes(right[index] as string), code) ? step : found),
    0,
  );
}
