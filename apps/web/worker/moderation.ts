/**
 * The moderation page and its routes, under `/api/moderation/`. Without the secret, or without a
 * session, they are not there: null is given, and whoever asked is answered as at any address that
 * is not known. Only the page itself and signing in can tell that there is a key.
 */
import { z } from 'zod';
import type { Judged, ModerationList } from '../src/opinions/moderation';
import { createAttempts } from './attempts';
import type { Env } from './env';
import { answer, bodyOf, fromElsewhere, isJson, parsed, refuse } from './http';
import { WINDOW_MS } from './limiter';
import { changeSql, LISTED, PUBLISHED_SQL, WAITING_SQL, type Listed } from './moderation-rules';
import { nameWarnings } from './names';
import { CLOSED_SESSION, hasSession, isKey, keyOf, openedSession } from './session';

/** The addresses of the page, one for each language of the interface: they are the same page. */
const PAGES = ['/moderazione', '/moderation'];
/** Where the build has it, as the files are asked for. */
const PAGE = '/moderation';

const PAGE_HEADERS = {
  'Cache-Control': 'no-store',
  // Should anything of a reader ever be taken for code, it would not run.
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  // After the first visit the browser does not even ask without encryption.
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

/**
 * Over a connection anyone on the way can read, nothing is taken: neither the key nor a session. Only
 * on this machine, where the app is tried, is there none better. Whether the hosting sends to the
 * encrypted address by itself is a setting of the domain, and is not relied on.
 */
const inTheClear = ({ protocol, hostname }: URL) =>
  protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname);

const signingIn = z.strictObject({ key: z.string() });
const acting = z.union([
  z.strictObject({ action: z.enum(['approve', 'reject', 'remove']) }),
  z.strictObject({ action: z.literal('spoiler'), off: z.boolean().default(false) }),
]);

const judged = (row: Listed, env: Env): Judged => ({
  id: row.id,
  book: row.book_id,
  kind: row.kind,
  ...(row.stars !== null && { stars: row.stars }),
  language: row.language,
  sent: row.created_at,
  name: row.name,
  text: row.text,
  spoiler: row.spoiler === 1,
  ...nameWarnings(row.name, env.RESERVED_NAMES),
  ...(row.parent_id !== null && {
    parent: {
      name: row.parent_name ?? '',
      text: row.parent_text ?? '',
      shown: row.parent_status === 'approved',
    },
  }),
});

async function list(env: Env, sql: string): Promise<Response> {
  const { results } = await env.DB.prepare(sql).all<Listed>();
  const had: ModerationList = {
    items: results.slice(0, LISTED).map((row) => judged(row, env)),
    more: results.length > LISTED,
  };
  return answer(had);
}

/** What was sent as JSON, or how it is refused. */
async function read<T>(request: Request, as: z.ZodType<T>): Promise<T | Response> {
  if (!isJson(request)) {
    return refuse(415, 'type');
  }
  const body = await bodyOf(request);
  if (body === null) {
    return refuse(413, 'large');
  }
  const sent = as.safeParse(parsed(body));
  return sent.success ? sent.data : refuse(400, 'invalid');
}

export function createModeration({ now = Date.now }: { now?: () => number } = {}) {
  const attempts = createAttempts(now);

  /**
   * Whether a request that changes something comes from the page. A browser always says where such a
   * request is from: one that does not is not from it.
   */
  const fromThePage = (request: Request) =>
    request.headers.has('origin') && !fromElsewhere(request);

  async function signIn(request: Request, env: Env, key: string): Promise<Response> {
    // First, or the page of another site would use up the attempts of whoever opens it.
    if (!fromThePage(request)) {
      return refuse(403, 'origin');
    }
    const tooMany = () => refuse(429, 'limited', { 'Retry-After': String(WINDOW_MS / 1000) });
    if (await attempts.flooding(request)) {
      return tooMany();
    }
    const sent = await read(request, signingIn);
    if (sent instanceof Response) {
      return sent;
    }
    const attempt = await attempts.take(env, key, request);
    if (!attempt) {
      return tooMany();
    }
    if (!(await isKey(key, sent.key))) {
      return refuse(401, 'key');
    }
    await attempt.forgiven();
    return answer({ status: 'open' }, 200, { 'Set-Cookie': await openedSession(key, now()) });
  }

  async function act(request: Request, env: Env, id: number): Promise<Response> {
    const asked = await read(request, acting);
    if (asked instanceof Response) {
      return asked;
    }
    const { results } = await env.DB.prepare(
      changeSql(asked.action, { off: 'off' in asked && asked.off }),
    )
      .bind(JSON.stringify([id]))
      .all<{ id: number }>();
    const changed = results.map((row) => row.id).sort((one, other) => one - other);
    // Dealt with already, or a reply to a message that is not shown.
    return changed.length === 0 ? refuse(409, 'unchanged') : answer({ changed });
  }

  return {
    /** Null for what is not there, whoever asks being told no more than that. */
    async api(request: Request, env: Env): Promise<Response | null> {
      const key = keyOf(env);
      const url = new URL(request.url);
      const route = `${request.method} ${url.pathname}`;
      if (key === null || inTheClear(url)) {
        return null;
      }
      if (route === 'POST /api/moderation/session') {
        return signIn(request, env, key);
      }
      if (!(await hasSession(key, request, now()))) {
        return null;
      }
      if (route === 'GET /api/moderation/pending') {
        return list(env, WAITING_SQL);
      }
      if (route === 'GET /api/moderation/published') {
        return list(env, PUBLISHED_SQL);
      }
      const leaving = route === 'DELETE /api/moderation/session';
      const [, id] = /^POST \/api\/moderation\/items\/([1-9]\d{0,14})$/.exec(route) ?? [];
      if (!leaving && id === undefined) {
        return null;
      }
      if (!fromThePage(request)) {
        return refuse(403, 'origin');
      }
      return leaving
        ? answer({ status: 'closed' }, 200, { 'Set-Cookie': CLOSED_SESSION })
        : act(request, env, Number(id));
    },

    /** The page, at its two addresses alone. */
    async page(request: Request, env: Env): Promise<Response | null> {
      const url = new URL(request.url);
      if (keyOf(env) === null || !PAGES.includes(url.pathname)) {
        return null;
      }
      if (inTheClear(url)) {
        url.protocol = 'https:';
        return new Response(null, {
          status: 301,
          headers: { Location: url.href, 'Cache-Control': 'no-store' },
        });
      }
      const file = await env.ASSETS.fetch(new Request(new URL(PAGE, url), request));
      const headers = new Headers(file.headers);
      Object.entries(PAGE_HEADERS).forEach(([name, value]) => headers.set(name, value));
      return new Response(file.body, { status: file.status, headers });
    },
  };
}
