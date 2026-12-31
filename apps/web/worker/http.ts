/** How the routes under `/api/` answer, and what they take in. */
import type { ErrorCode } from '../src/opinions/contract';
import type { ModerationError } from '../src/opinions/moderation';

const MAX_BYTES = 16 * 1024;

const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...headers } });

export const refuse = (
  status: number,
  error: ErrorCode | ModerationError,
  headers?: Record<string, string>,
) => answer({ error }, status, headers);

/**
 * Over a connection anyone on the way can read, nothing is taken: neither the key nor a session. Only
 * on this machine, where the app is tried, is there none better. Whether the hosting sends to the
 * encrypted address by itself is a setting of the domain, and is not relied on.
 */
export const inTheClear = ({ protocol, hostname }: URL) =>
  protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname);

/** The page of another site cannot send anything in the name of a reader. */
export function fromElsewhere({ headers, url }: Request): boolean {
  const origin = headers.get('origin');
  const site = headers.get('sec-fetch-site');
  return (
    (origin !== null && origin !== new URL(url).origin) ||
    (site !== null && site !== 'same-origin' && site !== 'none')
  );
}

export const isJson = ({ headers }: Request) =>
  (headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() === 'application/json';

/** Null when it is longer than a submission can be: no more than that is taken in. */
export async function bodyOf(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) {
    return null;
  }
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
