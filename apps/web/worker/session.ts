/**
 * Who may moderate: whoever knows the key the author has set as a secret of the worker
 * (`MODERATION_KEY`) and has the phone that makes the codes of another (`MODERATION_TOTP`), and for
 * twelve hours the browser they were given in, by a signed cookie. The server keeps no list of
 * sessions: changing either secret ends them all.
 */
import { APART } from '../src/books/shared.ts';
import { bytes, equalBytes, hex } from './bytes.ts';
import type { Env } from './env';
import { seedOf } from './totp.ts';

/** A key shorter than this is taken as not set. */
const SHORTEST = 16;
export const SESSION_MS = 12 * 60 * 60 * 1000;
/**
 * How many that could be a session are tried: a browser sends one. More can only be put there by
 * another site under the same domain, which could so keep the author out, and get nothing else.
 */
const COOKIES = 10;
const ATTRIBUTES = 'HttpOnly; Secure; SameSite=Strict';

/** What a session lets do, and where its cookie is sent. Each is signed with a key of its own. */
interface Kind {
  cookie: string;
  path: string;
  use: 'session' | 'reading';
}
export const MODERATING: Kind = {
  cookie: 'bivio_moderation',
  path: '/api/moderation',
  use: 'session',
};
/** Reads the books that wait and does nothing else: the only one sent outside the routes above. */
export const READING: Kind = {
  cookie: 'bivio_reading',
  path: `/${APART.slice(0, -1)}`,
  use: 'reading',
};

export interface Secrets {
  key: string;
  /** What the codes are made from. */
  seed: Uint8Array<ArrayBuffer>;
}

/** Null when either is not set, or cannot be one: the moderation is then not there. */
export function secretsOf(env: Env): Secrets | null {
  const key = (env.MODERATION_KEY ?? '').trim();
  const seed = seedOf(env.MODERATION_TOTP);
  return key.length >= SHORTEST && seed !== null ? { key, seed } : null;
}

/**
 * A key of its own for each use, so that what is made for one is worth nothing for another. It comes
 * from both secrets, so that it changes with either.
 */
async function derived({ key, seed }: Secrets, use: 'compare' | 'attempts' | Kind['use']) {
  const from = await crypto.subtle.importKey('raw', bytes(key), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: seed, info: bytes(`bivio moderation ${use}`) },
    from,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign'],
  );
}

const signed = async (key: CryptoKey, text: string) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes(text)));

/** Whether two texts are the same, taking the same time however much of one is in the other. */
async function same(key: CryptoKey, one: string, other: string): Promise<boolean> {
  const [a, b] = await Promise.all([signed(key, one), signed(key, other)]);
  return equalBytes(a, b);
}

export const isKey = async (secrets: Secrets, sent: string) =>
  same(await derived(secrets, 'compare'), secrets.key, sent.trim());

/** What a source is counted as: without the secrets it cannot be told from which address it was made. */
export async function sourceDigest(secrets: Secrets, source: string): Promise<string> {
  return hex(await signed(await derived(secrets, 'attempts'), source));
}

/** The cookie of a session: when it ends, and a signature of that. */
export async function openedSession(
  secrets: Secrets,
  time: number,
  { cookie, path, use }: Kind = MODERATING,
): Promise<string> {
  const end = String(time + SESSION_MS);
  const signature = hex(await signed(await derived(secrets, use), end));
  return `${cookie}=${end}.${signature}; Max-Age=${SESSION_MS / 1000}; Path=${path}; ${ATTRIBUTES}`;
}

export const closedSession = ({ cookie, path }: Kind) =>
  `${cookie}=; Max-Age=0; Path=${path}; ${ATTRIBUTES}`;

/** When the session of a request ends, in milliseconds; null when there is none. */
export async function sessionEnd(
  secrets: Secrets,
  request: Request,
  time: number,
  { cookie, use }: Kind = MODERATING,
): Promise<number | null> {
  const tokens = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((one) => one.trim())
    .filter((one) => one.startsWith(`${cookie}=`))
    .map((one) => /^(\d{1,15})\.([0-9a-f]{64})$/.exec(one.slice(cookie.length + 1)))
    .filter((found) => found !== null)
    .filter(([, end]) => Number(end) > time && Number(end) <= time + SESSION_MS)
    .slice(0, COOKIES);
  if (tokens.length === 0) {
    return null;
  }
  const signing = await derived(secrets, use);
  for (const [, end, signature] of tokens) {
    const right = hex(await signed(signing, end as string));
    if (await same(signing, right, signature as string)) {
      return Number(end);
    }
  }
  return null;
}
