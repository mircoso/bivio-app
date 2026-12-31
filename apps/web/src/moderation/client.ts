/** The page's side of the moderation: its routes, on the server the page comes from. */
import type { BookAction, ManagedBook } from '../books/shared';
import type { Asked, ModerationList } from '../opinions/moderation';

/**
 * Why something was not done: `closed` when there is no session, or no moderation at all, which the
 * server does not tell apart.
 */
export type Problem = 'credentials' | 'limited' | 'closed' | 'unchanged' | 'failed';

export interface Lists {
  waiting: ModerationList;
  published: ModerationList;
  books: ManagedBook[];
}

/** None of them rejects. */
export interface ModerationService {
  /** The key and the code of the app go together: which one is wrong is not told. */
  signIn: (key: string, code: string) => Promise<Problem | null>;
  signOut: () => Promise<Problem | null>;
  lists: () => Promise<Lists | Problem>;
  /** The ids of all that has changed: what is taken down takes its replies with it. */
  act: (id: number, asked: Asked) => Promise<number[] | Problem>;
  decide: (book: string, action: BookAction) => Promise<string[] | Problem>;
}

export interface ModerationEnvironment {
  /** The folder of the routes, ending with `/`. */
  base: URL;
  fetcher: (url: string, init: RequestInit) => Promise<Response>;
}

/** How long an answer is waited for. */
const TIMEOUT_MS = 20_000;

const PROBLEMS: Record<number, Problem> = {
  401: 'credentials',
  404: 'closed',
  409: 'unchanged',
  429: 'limited',
};

export function createModerationService({
  base,
  fetcher,
}: ModerationEnvironment): ModerationService {
  async function ask<Body extends object>(
    method: string,
    path: string,
    has: keyof Body & string,
    body?: unknown,
  ): Promise<Body | Problem> {
    try {
      const response = await fetcher(new URL(path, base).href, {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(body !== undefined && {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      });
      if (!response.ok) {
        return PROBLEMS[response.status] ?? 'failed';
      }
      const had = (await response.json()) as Body;
      return has in had ? had : 'failed';
    } catch (error) {
      console.warn('The moderation cannot be reached', error);
      return 'failed';
    }
  }
  const done = (had: object | Problem) => (typeof had === 'string' ? had : null);

  return {
    signIn: async (key, code) =>
      done(await ask<{ status: string }>('POST', 'session', 'status', { key, code })),
    signOut: async () => done(await ask<{ status: string }>('DELETE', 'session', 'status')),
    async lists() {
      const [waiting, published, books] = await Promise.all([
        ask<ModerationList>('GET', 'pending', 'items'),
        ask<ModerationList>('GET', 'published', 'items'),
        ask<{ items: ManagedBook[] }>('GET', 'books', 'items'),
      ]);
      if (typeof waiting === 'string') {
        return waiting;
      }
      if (typeof published === 'string') {
        return published;
      }
      return typeof books === 'string' ? books : { waiting, published, books: books.items };
    },
    async act(id, asked) {
      const had = await ask<{ changed: number[] }>('POST', `items/${id}`, 'changed', asked);
      return typeof had === 'string' ? had : had.changed;
    },
    async decide(book, action) {
      const had = await ask<{ changed: string[] }>('POST', `books/${book}`, 'changed', { action });
      return typeof had === 'string' ? had : had.changed;
    },
  };
}
