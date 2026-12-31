/**
 * The routes of the opinions, all under `/api/`: reading what has been approved, and sending what
 * will be read before it is. There is no route that moderates: that is done on the database, with
 * the author's own login (`scripts/moderate.ts`).
 *
 * Every query takes its values apart from its text. Nothing sent by a reader is written to a log.
 */
import type {
  ErrorCode,
  Opinion,
  Post,
  Rating,
  Review,
  Submission,
} from '../src/opinions/contract';
import type { Env } from './env';
import { createLimiter } from './limiter';
import { latinName, reservedName } from './names';
import { sourcesOf } from './source';
import { readSubmission } from './validation';

/** How many contributions come at once. */
const PAGE = 20;
const REPLIES = 200;
const MAX_BYTES = 16 * 1024;
const PER_SOURCE = 5;
const READS = 200;
const RATINGS_SECONDS = 60;
/** Bounds on what all sources together can have the database hold. */
const WAITING = 500;
const WITHIN_AN_HOUR = 60;

const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...headers } });

const refuse = (status: number, error: ErrorCode, headers?: Record<string, string>) =>
  answer({ error }, status, headers);

interface Row {
  id: number;
  parent_id: number | null;
  stars: number;
  text: string;
  name: string;
  language: string;
  spoiler: number;
  created_at: string;
}

const COLUMNS = 'id, parent_id, stars, text, name, language, spoiler, created_at';

const shown = ({ id, name, text, language, spoiler, created_at }: Row): Opinion => ({
  id,
  name,
  text,
  language,
  spoiler: spoiler === 1,
  date: created_at.slice(0, 10),
});

const rounded = (average: number) => Math.round(average * 10) / 10;

/** A whole number of the configuration, or the usual one. */
const setting = (value: string | undefined, usual: number) =>
  /^\d+$/.test(value ?? '') ? Number(value) : usual;

/** The author has closed the door to new contributions; the others are still read. */
const paused = (env: Env) =>
  !['', 'no', 'false', '0'].includes((env.SUBMISSIONS_PAUSED ?? '').trim().toLowerCase()) ||
  setting(env.SUBMISSIONS_PER_SOURCE, PER_SOURCE) === 0;

/** One page of the approved contributions of a kind, and where the older ones start. */
async function page(env: Env, book: string, kind: 'review' | 'post', before: number) {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM opinions
     WHERE status = 'approved' AND kind = ? AND book_id = ? AND id < ?
     ORDER BY id DESC LIMIT ?`,
  )
    .bind(kind, book, before, PAGE + 1)
    .all<Row>();
  const rows = results.slice(0, PAGE);
  return { rows, next: results.length > PAGE ? (rows.at(-1) as Row).id : null };
}

async function reviews(env: Env, book: string, before: number) {
  const { rows, next } = await page(env, book, 'review', before);
  // Read afresh, so that it agrees with the list under it: it is one book's only.
  const all = await env.DB.prepare(
    `SELECT COUNT(*) AS count, AVG(stars) AS average FROM opinions
     WHERE status = 'approved' AND kind = 'review' AND book_id = ?`,
  )
    .bind(book)
    .first<Rating>();
  return answer({
    rating: all && all.count > 0 ? { average: rounded(all.average), count: all.count } : null,
    items: rows.map((row): Review => ({ ...shown(row), stars: row.stars })),
    next,
    // Said with what the page asks for anyway, so that it shows no form that could not be sent.
    paused: paused(env),
  });
}

async function posts(env: Env, book: string, before: number) {
  const { rows, next } = await page(env, book, 'post', before);
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM opinions
     WHERE parent_id IN (SELECT value FROM json_each(?)) AND status = 'approved'
     ORDER BY id LIMIT ?`,
  )
    .bind(JSON.stringify(rows.map((row) => row.id)), REPLIES)
    .all<Row>();
  return answer({
    items: rows.map((row): Post => ({
      ...shown(row),
      replies: results.filter((reply) => reply.parent_id === row.id).map(shown),
    })),
    next,
    paused: paused(env),
  });
}

async function readAverages(env: Env): Promise<Record<string, Rating>> {
  const { results } = await env.DB.prepare(
    `SELECT book_id, COUNT(*) AS count, AVG(stars) AS average FROM opinions
     WHERE status = 'approved' AND kind = 'review' GROUP BY book_id`,
  ).all<Rating & { book_id: string }>();
  return Object.fromEntries(
    results.map(({ book_id, average, count }) => [book_id, { average: rounded(average), count }]),
  );
}

/** The page of another site cannot send anything in the name of a reader. */
function fromElsewhere({ headers, url }: Request): boolean {
  const origin = headers.get('origin');
  const site = headers.get('sec-fetch-site');
  return (
    (origin !== null && origin !== new URL(url).origin) ||
    (site !== null && site !== 'same-origin' && site !== 'none')
  );
}

/** Null when it is longer than a submission can be: no more than that is taken in. */
async function bodyOf(request: Request): Promise<string | null> {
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

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Keeps a submission unless a bound is reached or what it answers is not shown: one statement, so
 * that nothing can come between counting and writing, however many send at once.
 */
async function keep(env: Env, book: string, sent: Submission, time: Date): Promise<boolean> {
  const parent = sent.parent ?? null;
  const hourAgo = new Date(time.getTime() - 60 * 60 * 1000).toISOString();
  const { meta } = await env.DB.prepare(
    `INSERT INTO opinions (book_id, kind, parent_id, stars, text, name, language, spoiler, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM opinions WHERE status = 'pending') < ?
       AND (SELECT COUNT(*) FROM opinions WHERE created_at > ?) < ?
       AND (? IS NULL OR EXISTS (SELECT 1 FROM opinions
            WHERE id = ? AND book_id = ? AND kind = 'post' AND status = 'approved'))`,
  )
    .bind(
      book,
      sent.kind,
      parent,
      sent.stars ?? null,
      sent.text,
      sent.name,
      sent.language,
      sent.spoiler ? 1 : 0,
      time.toISOString(),
      WAITING,
      hourAgo,
      WITHIN_AN_HOUR,
      parent,
      parent,
      book,
    )
    .run();
  return meta.changes > 0;
}

/** Whether there is a post of this book, shown, to answer. */
const answerable = async (env: Env, book: string, parent: number) =>
  (await env.DB.prepare(
    `SELECT id FROM opinions
     WHERE id = ? AND book_id = ? AND kind = 'post' AND status = 'approved'`,
  )
    .bind(parent, book)
    .first()) !== null;

export function createApi({ now = Date.now }: { now?: () => number } = {}) {
  const limited = createLimiter(now);
  /** Reading has turns of its own. */
  const reading = createLimiter(now);
  let kept: { at: number; averages: Record<string, Rating> } | undefined;
  /**
   * The averages of all books, which mean going through every review: an instance reads them at
   * most once a minute. They are numbers only: what is taken down is gone at once from the texts,
   * which are never kept, and from these a minute later.
   *
   * Only what has been read is kept, never a reading still going on: in the runtime a request
   * cannot wait for what another has asked for. Those that find nothing each read, as many as
   * the limit on reading lets them.
   */
  const averages = async (env: Env) => {
    const at = now();
    const seconds = setting(env.RATINGS_CACHE_SECONDS, RATINGS_SECONDS);
    if (kept && at - kept.at < seconds * 1000) {
      return kept.averages;
    }
    const read = await readAverages(env);
    kept = { at, averages: read };
    return read;
  };
  /** By id, whether the book takes contributions. */
  let known: Map<string, boolean> | undefined;
  const books = async (env: Env, request: Request) => {
    if (!known) {
      const response = await env.ASSETS.fetch(
        new Request(new URL('/known-books.json', request.url)),
      );
      if (!response.ok) {
        throw new Error(`The list of books cannot be read: ${response.status}`);
      }
      known = new Map(Object.entries((await response.json()) as Record<string, boolean>));
    }
    return known;
  };

  const received = () => answer({ status: 'received' }, 202);

  async function submit(request: Request, env: Env, book: string) {
    if (fromElsewhere(request)) {
      return refuse(403, 'origin');
    }
    if (paused(env)) {
      return refuse(503, 'paused');
    }
    // Before anything else, so that what is refused counts too. Not before the check above: the
    // page of another site would use up the turns of whoever opens it, and stores nothing anyway.
    const wait = await limited(
      sourcesOf(request.headers.get('cf-connecting-ip')),
      setting(env.SUBMISSIONS_PER_SOURCE, PER_SOURCE),
    );
    if (wait > 0) {
      return refuse(429, 'limited', { 'Retry-After': String(wait) });
    }
    const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (type !== 'application/json') {
      return refuse(415, 'type');
    }
    const open = (await books(env, request)).get(book);
    if (open === undefined) {
      return refuse(404, 'unknown');
    }
    // A book for young children: nothing is taken for it, whatever the page that asks shows.
    if (open !== true) {
      return refuse(403, 'closed');
    }
    const body = await bodyOf(request);
    if (body === null) {
      return refuse(413, 'large');
    }
    const sent = readSubmission(parsed(body));
    if (!sent) {
      return refuse(400, 'invalid');
    }
    // Dropped without saying so, which would tell what gave it away.
    if (sent.extra) {
      return received();
    }
    if (!latinName(sent.name)) {
      return refuse(400, 'letters');
    }
    if (reservedName(sent.name, env.RESERVED_NAMES)) {
      return refuse(400, 'name');
    }
    if (await keep(env, book, sent, new Date(now()))) {
      return received();
    }
    if (sent.parent !== undefined && !(await answerable(env, book, sent.parent))) {
      return refuse(409, 'parent');
    }
    return refuse(429, 'busy', { 'Retry-After': '3600' });
  }

  /** Null when the sender may read on: a source that reads without end spends what is for all. */
  async function tooMuch(request: Request, env: Env): Promise<Response | null> {
    const wait = await reading(
      sourcesOf(request.headers.get('cf-connecting-ip')),
      setting(env.READS_PER_SOURCE, READS),
    );
    return wait > 0 ? refuse(429, 'limited', { 'Retry-After': String(wait) }) : null;
  }

  async function route(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const allow = (method: string) =>
      request.method === method ? null : refuse(405, 'method', { Allow: method });

    if (url.pathname === '/api/ratings') {
      return (
        allow('GET') ?? (await tooMuch(request, env)) ?? answer({ ratings: await averages(env) })
      );
    }
    const [, book, list] =
      /^\/api\/books\/([^/]+)\/(reviews|posts|opinions)$/.exec(url.pathname) ?? [];
    if (book === undefined) {
      return refuse(404, 'unknown');
    }
    if (list === 'opinions') {
      return allow('POST') ?? (await submit(request, env, book));
    }
    const refused = allow('GET') ?? (await tooMuch(request, env));
    if (refused) {
      return refused;
    }
    if (!(await books(env, request)).has(book)) {
      return refuse(404, 'unknown');
    }
    const asked = url.searchParams.get('before');
    const before = asked === null ? Number.MAX_SAFE_INTEGER : Number(asked);
    if (!/^[1-9]\d*$/.test(asked ?? '1') || !Number.isSafeInteger(before)) {
      return refuse(400, 'invalid');
    }
    return list === 'reviews' ? reviews(env, book, before) : posts(env, book, before);
  }

  return async (request: Request, env: Env): Promise<Response> => {
    try {
      return await route(request, env);
    } catch (error) {
      // The message of the database, which names no value bound to a query.
      console.error('The request failed', error instanceof Error ? error.message : error);
      return refuse(500, 'failed');
    }
  };
}
