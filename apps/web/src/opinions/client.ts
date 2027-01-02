/**
 * The app's side of the opinions: reading and sending, on the server the app itself comes from.
 * Reading a book never waits for any of it, and needs none of it.
 */
import type { PostsPage, Rating, ReviewsPage, Submission } from './contract';

/** A published build has the service; one made for tests or development only where it says so. */
export const opinionsEnabled = (mode: string, flag: unknown): boolean =>
  mode === 'production' || flag === 'on';

export type Sent =
  | 'received'
  | 'invalid'
  | 'limited'
  | 'busy'
  | 'paused'
  | 'closed'
  | 'name'
  | 'letters'
  | 'parent'
  | 'adult'
  | 'offline'
  | 'failed';

export interface Opinions {
  /** The averages of the books: asked once a visit; empty while they cannot be had. */
  ratings: () => Promise<Record<string, Rating>>;
  /** Those already at hand. */
  knownRatings: () => Record<string, Rating> | null;
  /** A page of the reviews, or of the discussion; rejects when it cannot be had. */
  reviews: (book: string, before?: number) => Promise<ReviewsPage>;
  posts: (book: string, before?: number) => Promise<PostsPage>;
  /** Never rejects. */
  send: (book: string, submission: Submission) => Promise<Sent>;
  /**
   * Whether the reader has said to be of age. Kept in memory alone, until the page is closed or
   * loaded anew: nothing is written on the device.
   */
  isAdult: () => boolean;
  declareAdult: () => void;
}

export interface OpinionsEnvironment {
  /** The folder of the routes, ending with `/`. */
  base: URL;
  fetcher: (url: string, init: RequestInit) => Promise<Response>;
  online?: () => boolean;
}

/** How long an answer is waited for. */
const TIMEOUT_MS = 20_000;

const REFUSALS: readonly Sent[] = [
  'invalid',
  'limited',
  'busy',
  'paused',
  'closed',
  'adult',
  'name',
  'letters',
  'parent',
];

export function createOpinions({
  base,
  fetcher,
  online = () => navigator.onLine,
}: OpinionsEnvironment): Opinions {
  let known: Record<string, Rating> | null = null;
  let adult = false;
  let asking: Promise<Record<string, Rating>> | null = null;

  const request = (path: string, init: RequestInit = {}) =>
    fetcher(new URL(path, base).href, {
      // Nothing of it is kept: what was taken down must not be read again from the device.
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
    });

  const get = async <Body>(path: string, has: (body: Body) => boolean): Promise<Body> => {
    const response = await request(path);
    if (!response.ok) {
      throw new Error(`The opinions cannot be read: ${response.status}`);
    }
    // A copy of the app with no service answers with a page, which is not JSON.
    const body = (await response.json()) as Body;
    if (!has(body)) {
      throw new Error('This is not the service of the opinions');
    }
    return body;
  };

  const list = <Page extends ReviewsPage | PostsPage>(
    book: string,
    of: 'reviews' | 'posts',
    before?: number,
  ) =>
    get<Page>(
      `books/${encodeURIComponent(book)}/${of}${before === undefined ? '' : `?before=${before}`}`,
      (page) => Array.isArray(page.items),
    );

  return {
    ratings() {
      if (known) {
        return Promise.resolve(known);
      }
      if (!online()) {
        return Promise.resolve({});
      }
      asking ??= get<{ ratings: Record<string, Rating> }>(
        'ratings',
        (body) => typeof body.ratings === 'object',
      ).then(
        (body) => (known = body.ratings),
        (error: unknown) => {
          console.warn('The averages of the books cannot be had now', error);
          asking = null;
          return {};
        },
      );
      return asking;
    },
    knownRatings: () => known,
    isAdult: () => adult,
    declareAdult: () => {
      adult = true;
    },
    reviews: (book, before) => list<ReviewsPage>(book, 'reviews', before),
    posts: (book, before) => list<PostsPage>(book, 'posts', before),
    async send(book, submission) {
      if (!online()) {
        return 'offline';
      }
      try {
        const response = await request(`books/${encodeURIComponent(book)}/opinions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(submission),
        });
        const body = (await response.json()) as { status?: string; error?: Sent };
        if (response.status === 202 && body.status === 'received') {
          return 'received';
        }
        return body.error && REFUSALS.includes(body.error) ? body.error : 'failed';
      } catch (error) {
        console.warn('The opinion cannot be sent', error);
        return 'failed';
      }
    },
  };
}
