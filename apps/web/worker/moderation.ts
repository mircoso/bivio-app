/**
 * The moderation page and its routes, under `/api/moderation/`. Without its two secrets, or without a
 * session, they are not there: null is given, and whoever asked is answered as at any address that
 * is not known. Only the page itself and signing in can tell that they are set.
 */
import { z } from 'zod';
import type { Judged, ModerationList } from '../src/opinions/moderation';
import { createAttempts } from './attempts';
import type { Books } from './books';
import type { Env } from './env';
import { answer, bodyOf, fromElsewhere, inTheClear, isJson, parsed, refuse } from './http';
import { WINDOW_MS } from './limiter';
import { changeSql, LISTED, PUBLISHED_SQL, WAITING_SQL, type Listed } from './moderation-rules';
import { nameWarnings } from './names';
import {
  closedSession,
  isKey,
  MODERATING,
  openedSession,
  READING,
  secretsOf,
  sessionEnd,
  type Secrets,
} from './session';
import { stepOf } from './totp.ts';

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

const signingIn = z.strictObject({ key: z.string(), code: z.string() });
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

const deciding = z.strictObject({ action: z.enum(['publish', 'withdraw']) });

/** Gives both cookies: the one that moderates, and the one that only reads. */
function withCookies(body: unknown, cookies: readonly string[]): Response {
  const response = answer(body);
  cookies.forEach((cookie) => response.headers.append('Set-Cookie', cookie));
  return response;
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

/**
 * Whether the code of a step is still to be used, and from now on it is not: of many at once, one
 * alone is told so. A step of 0 is never good, and asks the same of the database as any other.
 */
async function useStep(env: Env, step: number): Promise<boolean> {
  const used = await env.DB.prepare(
    `INSERT INTO moderation_codes (id, step) VALUES (1, ?1)
     ON CONFLICT (id) DO UPDATE SET step = excluded.step WHERE excluded.step > moderation_codes.step
     RETURNING step`,
  )
    .bind(step)
    .first<{ step: number }>();
  return used !== null && used.step > 0;
}

export function createModeration({ now, books }: { now: () => number; books: Books }) {
  const attempts = createAttempts(now);

  /**
   * Whether a request that changes something comes from the page. A browser always says where such a
   * request is from: one that does not is not from it.
   */
  const fromThePage = (request: Request) =>
    request.headers.has('origin') && !fromElsewhere(request);

  async function signIn(request: Request, env: Env, secrets: Secrets): Promise<Response> {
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
    const attempt = await attempts.take(env, secrets, request);
    if (!attempt) {
      return tooMany();
    }
    // Both are always looked at, and the database asked: which one is wrong is told neither by the
    // answer nor by how long it takes. A right code with a wrong key is not used up.
    const [known, step] = await Promise.all([
      isKey(secrets, sent.key),
      stepOf(secrets.seed, sent.code, now()),
    ]);
    if (!(await useStep(env, known ? step : 0))) {
      return refuse(401, 'credentials');
    }
    await attempt.forgiven();
    const time = now();
    return withCookies(
      { status: 'open' },
      await Promise.all([MODERATING, READING].map((kind) => openedSession(secrets, time, kind))),
    );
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

  async function decide(request: Request, env: Env, id: string): Promise<Response> {
    const asked = await read(request, deciding);
    if (asked instanceof Response) {
      return asked;
    }
    const done = await books.change(env, request, id, asked.action);
    if (done === null) {
      return refuse(404, 'unknown');
    }
    return done === 'changed' ? answer({ changed: [id] }) : refuse(409, done);
  }

  return {
    /** Null for what is not there, whoever asks being told no more than that. */
    async api(request: Request, env: Env): Promise<Response | null> {
      const secrets = secretsOf(env);
      const url = new URL(request.url);
      const route = `${request.method} ${url.pathname}`;
      if (secrets === null || inTheClear(url)) {
        return null;
      }
      if (route === 'POST /api/moderation/session') {
        return signIn(request, env, secrets);
      }
      if ((await sessionEnd(secrets, request, now())) === null) {
        return null;
      }
      if (route === 'GET /api/moderation/pending') {
        return list(env, WAITING_SQL);
      }
      if (route === 'GET /api/moderation/published') {
        return list(env, PUBLISHED_SQL);
      }
      if (route === 'GET /api/moderation/books') {
        return answer({ items: await books.list(env, request) });
      }
      const leaving = route === 'DELETE /api/moderation/session';
      const [, id] = /^POST \/api\/moderation\/items\/([1-9]\d{0,14})$/.exec(route) ?? [];
      const [, book] = /^POST \/api\/moderation\/books\/([a-z0-9][a-z0-9_-]*)$/.exec(route) ?? [];
      if (!leaving && id === undefined && book === undefined) {
        return null;
      }
      if (!fromThePage(request)) {
        return refuse(403, 'origin');
      }
      if (leaving) {
        return withCookies({ status: 'closed' }, [MODERATING, READING].map(closedSession));
      }
      return book === undefined ? act(request, env, Number(id)) : decide(request, env, book);
    },

    /** The page, at its two addresses alone. */
    async page(request: Request, env: Env): Promise<Response | null> {
      const url = new URL(request.url);
      if (secretsOf(env) === null || !PAGES.includes(url.pathname)) {
        return null;
      }
      // Only the page: the app at that address has the games of whoever uses it there.
      const elsewhere = env.OFFICIAL_HOST !== undefined && url.hostname.endsWith('.workers.dev');
      if (elsewhere || inTheClear(url)) {
        url.protocol = 'https:';
        if (elsewhere) {
          url.host = env.OFFICIAL_HOST as string;
        }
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
