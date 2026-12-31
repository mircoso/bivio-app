/**
 * The books that are not the same for everyone: which are shown to whom, and the files of those the
 * app is not built with. A book of `stories` is a static file and never comes here; what is decided
 * of it does.
 *
 * What a book is comes from the build (its index), what has been decided of it from the database.
 */
import {
  APART,
  AWAITING,
  DIFFERENCES,
  FORMAT,
  INDEX,
  type Awaiting,
  type BookAction,
  type BookIndex,
  type BookState,
  type Differences,
  type Indexed,
  type ManagedBook,
} from '../src/books/shared';
import type { Env } from './env';
import { answer, inTheClear, refuse } from './http';
import { nothing } from './nothing';
import { READING, secretsOf, sessionEnd } from './session';

interface Decided {
  id: string;
  state: BookState;
  shipped: number;
  changed_at: string;
}

/** The files of a draft, at the addresses the build writes and no others. */
const FILE = new RegExp(
  `^/${APART}([a-z0-9][a-z0-9_-]*)/(?:(?:img|cover)/)?[\\w-]+\\.(?:json|svg|png|jpe?g|webp)$`,
);

/**
 * All that has been decided: a few rows, read whole, so that no book is asked for by its name. With no
 * table nobody can have decided anything yet: the opinions and the app are not to stop for that.
 */
async function decisions(env: Env): Promise<Map<string, Decided>> {
  try {
    const { results } = await env.DB.prepare(
      'SELECT id, state, shipped, changed_at FROM books',
    ).all<Decided>();
    return new Map(results.map((row) => [row.id, row]));
  } catch (error) {
    if (error instanceof Error && /no such table: books\b/.test(error.message)) {
      return new Map();
    }
    throw error;
  }
}

/** A draft that did not pass its checks is never for everyone, whatever has been decided before. */
function stateOf({ id, draft }: Indexed, decided: ReadonlyMap<string, Decided>): BookState {
  const state = decided.get(id)?.state ?? (draft ? 'waiting' : 'public');
  return draft && !draft.ready ? 'waiting' : state;
}

/**
 * Each changes one row, and only from the other state: of many at once, one alone is told that it
 * did. `?1` is the book, `?2` when.
 */
const CHANGES: Record<BookAction, Record<'draft' | 'story', string>> = {
  publish: {
    draft: `INSERT INTO books (id, state, changed_at) VALUES (?1, 'public', ?2)
      ON CONFLICT (id) DO UPDATE SET state = 'public', changed_at = ?2 WHERE state = 'waiting'
      RETURNING id`,
    story: `UPDATE books SET state = 'public', changed_at = ?2
      WHERE id = ?1 AND state = 'waiting' RETURNING id`,
  },
  withdraw: {
    draft: `UPDATE books SET state = 'waiting', changed_at = ?2
      WHERE id = ?1 AND state = 'public' RETURNING id`,
    story: `INSERT INTO books (id, state, shipped, changed_at) VALUES (?1, 'waiting', 1, ?2)
      ON CONFLICT (id) DO UPDATE SET state = 'waiting', shipped = 1, changed_at = ?2
      WHERE state = 'public' RETURNING id`,
  },
};

export function createBooks(now: () => number) {
  /** The index is part of the build, as this is: it does not change while an instance lives. */
  let known: ReadonlyMap<string, Indexed> | undefined;
  async function indexed(env: Env, request: Request): Promise<ReadonlyMap<string, Indexed>> {
    if (!known) {
      const response = await env.ASSETS.fetch(new Request(new URL(`/${INDEX}`, request.url)));
      if (!response.ok) {
        throw new Error(`The list of books cannot be read: ${response.status}`);
      }
      const { books } = (await response.json()) as BookIndex;
      known = new Map(books.map((book) => [book.id, book]));
    }
    return known;
  }

  const read = async (env: Env, request: Request) => {
    const [index, decided] = await Promise.all([indexed(env, request), decisions(env)]);
    const books = [...index.values()].map((book) => ({ book, state: stateOf(book, decided) }));
    return { index, decided, books };
  };
  type Read = Awaited<ReturnType<typeof read>>;

  /**
   * What everyone is told. Of a book that waits and was never part of the app, nothing. One that was
   * published from here is told of also once it is part of the app: the apps of before have not got it.
   */
  const differences = ({ index, decided, books }: Read): Differences => ({
    format: FORMAT,
    add: books.flatMap(({ book, state }) =>
      state === 'public' && (book.draft || decided.has(book.id)) ? [book.card] : [],
    ),
    hide: [...decided.values()]
      .filter(({ id, state, shipped }) => {
        const book = index.get(id);
        const inTheApp = shipped === 1 || (book !== undefined && !book.draft);
        return inTheApp && (book ? stateOf(book, decided) : state) === 'waiting';
      })
      .map(({ id }) => id)
      .sort(),
  });

  const awaiting = ({ books }: Read, until: number): Awaiting => {
    const waiting = books.filter(({ state }) => state === 'waiting').map(({ book }) => book);
    return {
      format: FORMAT,
      books: waiting.flatMap(({ draft, card }) => (draft ? [card] : [])),
      held: waiting.flatMap(({ id, draft }) => (draft ? [] : [id])),
      until,
    };
  };

  return {
    /** The books for everyone, and whether each takes opinions. */
    async open(env: Env, request: Request): Promise<ReadonlyMap<string, boolean>> {
      const { books } = await read(env, request);
      return new Map(
        books.flatMap(({ book, state }) =>
          state === 'public' ? [[book.id, book.opinions] as const] : [],
        ),
      );
    },

    /**
     * Any address under the prefix. The same is looked at for all of them, and what is not to be
     * seen is answered as what is not there.
     */
    async file(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url);
      try {
        const secrets = secretsOf(env);
        const [had, until] = await Promise.all([
          read(env, request),
          secrets === null || inTheClear(url) ? null : sessionEnd(secrets, request, now(), READING),
        ]);
        if (!['GET', 'HEAD'].includes(request.method)) {
          return await nothing(request, env);
        }
        if (url.pathname === `/${DIFFERENCES}`) {
          return answer(differences(had));
        }
        if (url.pathname === `/${AWAITING}` && until !== null) {
          return answer(awaiting(had, until));
        }
        const id = FILE.exec(url.pathname)?.[1];
        const book = id === undefined ? undefined : had.index.get(id);
        const state = book?.draft && stateOf(book, had.decided);
        if (state !== 'public' && (state === undefined || until === null)) {
          return await nothing(request, env);
        }
        const file = await env.ASSETS.fetch(request);
        // Not a file of this version of the book.
        if (file.status === 404) {
          return await nothing(request, env);
        }
        const headers = new Headers(file.headers);
        headers.set('X-Robots-Tag', 'noindex');
        // Asked about each time, so that one withdrawn is not shown by a browser that had it.
        headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
        if (state !== 'public') {
          headers.set('Cache-Control', 'private, no-store');
          headers.delete('ETag');
        }
        return new Response(file.body, { status: file.status, headers });
      } catch (error) {
        console.error('The books cannot be told', error instanceof Error ? error.message : error);
        return refuse(503, 'failed');
      }
    },

    /** All of them, for the moderation page. */
    async list(env: Env, request: Request): Promise<ManagedBook[]> {
      const { books, decided } = await read(env, request);
      return books.map(({ book: { id, card, draft }, state }) => {
        const changed = decided.get(id)?.changed_at;
        return {
          id,
          state,
          card,
          ...(draft && { draft }),
          ...(changed !== undefined && { changed }),
        };
      });
    },

    /** Null for a book there is not. */
    async change(
      env: Env,
      request: Request,
      id: string,
      action: BookAction,
    ): Promise<'changed' | 'unchanged' | 'unready' | null> {
      const book = (await indexed(env, request)).get(id);
      if (!book) {
        return null;
      }
      if (action === 'publish' && book.draft && !book.draft.ready) {
        return 'unready';
      }
      const changed = await env.DB.prepare(CHANGES[action][book.draft ? 'draft' : 'story'])
        .bind(id, new Date(now()).toISOString())
        .first();
      return changed === null ? 'unchanged' : 'changed';
    },
  };
}

export type Books = ReturnType<typeof createBooks>;
