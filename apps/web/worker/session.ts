/**
 * Who may moderate: whoever knows the key the author has set as a secret of the worker
 * (`MODERATION_KEY`), and for twelve hours the browser it was given in, by a signed cookie. The
 * server keeps no list of sessions: changing the key ends them all.
 */
import type { Env } from './env';

/** A key shorter than this is taken as not set. */
const SHORTEST = 16;
export const SESSION_MS = 12 * 60 * 60 * 1000;
const COOKIE = 'bivio_moderation';
/**
 * How many that could be a session are tried: a browser sends one. More can only be put there by
 * another site under the same domain, which could so keep the author out, and get nothing else.
 */
const COOKIES = 10;
const ATTRIBUTES = 'Path=/api/moderation; HttpOnly; Secure; SameSite=Strict';

/** Null when none has been set that is long enough: the moderation is then not there. */
export function keyOf(env: Env): string | null {
  const key = (env.MODERATION_KEY ?? '').trim();
  return key.length >= SHORTEST ? key : null;
}

const bytes = (text: string) => new TextEncoder().encode(text);

/** A key of its own for each use, so that what is made for one is worth nothing for another. */
async function derived(key: string, use: 'compare' | 'session' | 'attempts') {
  const from = await crypto.subtle.importKey('raw', bytes(key), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: bytes(''), info: bytes(`bivio moderation ${use}`) },
    from,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign'],
  );
}

const signed = async (key: CryptoKey, text: string) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes(text)));

const hex = (from: Uint8Array) =>
  Array.from(from, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Whether two digests are the same: read to the end, wherever they differ. */
export const equalBytes = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length &&
  one.reduce((differences, byte, at) => differences | (byte ^ (other[at] as number)), 0) === 0;

/** Whether two texts are the same, taking the same time however much of one is in the other. */
async function same(key: CryptoKey, one: string, other: string): Promise<boolean> {
  const [a, b] = await Promise.all([signed(key, one), signed(key, other)]);
  return equalBytes(a, b);
}

export const isKey = async (key: string, sent: string) =>
  same(await derived(key, 'compare'), key, sent.trim());

/** What a source is counted as: without the key it cannot be told from which address it was made. */
export async function sourceDigest(key: string, source: string): Promise<string> {
  return hex(await signed(await derived(key, 'attempts'), source));
}

/** The cookie of a session: when it ends, and a signature of that. */
export async function openedSession(key: string, time: number): Promise<string> {
  const end = String(time + SESSION_MS);
  const signature = hex(await signed(await derived(key, 'session'), end));
  return `${COOKIE}=${end}.${signature}; Max-Age=${SESSION_MS / 1000}; ${ATTRIBUTES}`;
}

export const CLOSED_SESSION = `${COOKIE}=; Max-Age=0; ${ATTRIBUTES}`;

export async function hasSession(key: string, request: Request, time: number): Promise<boolean> {
  const tokens = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((one) => one.trim())
    .filter((one) => one.startsWith(`${COOKIE}=`))
    .map((one) => /^(\d{1,15})\.([0-9a-f]{64})$/.exec(one.slice(COOKIE.length + 1)))
    .filter((found) => found !== null)
    .filter(([, end]) => Number(end) > time && Number(end) <= time + SESSION_MS)
    .slice(0, COOKIES);
  if (tokens.length === 0) {
    return false;
  }
  const signing = await derived(key, 'session');
  for (const [, end, signature] of tokens) {
    const right = hex(await signed(signing, end as string));
    if (await same(signing, right, signature as string)) {
      return true;
    }
  }
  return false;
}
