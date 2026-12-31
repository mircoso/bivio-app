import { describe, expect, it } from 'vitest';
import type { ReviewsPage, Submission } from './contract';
import { createOpinions, opinionsEnabled } from './client';

const BASE = new URL('https://bivio.test/api/');

interface Asked {
  url: string;
  init: RequestInit;
}

/** A service that answers as told, and remembers what it was asked. */
function service(answer: (url: string) => Response | Promise<Response>) {
  const asked: Asked[] = [];
  let online = true;
  const opinions = createOpinions({
    base: BASE,
    fetcher: async (url, init = {}) => {
      asked.push({ url: String(url), init });
      return answer(String(url));
    },
    online: () => online,
  });
  return { opinions, asked, cut: (value: boolean) => void (online = !value) };
}

const page: ReviewsPage = { rating: null, items: [], next: null };
const sent: Submission = { kind: 'post', text: 't', name: 'n', language: 'it', spoiler: false };

describe('whether this build has the service', () => {
  it('is so for a published one, and for a test one that says so', () => {
    expect(opinionsEnabled('production', undefined)).toBe(true);
    expect(opinionsEnabled('e2e', 'on')).toBe(true);
    expect(opinionsEnabled('e2e', undefined)).toBe(false);
    expect(opinionsEnabled('development', undefined)).toBe(false);
  });
});

describe('reading', () => {
  it('asks the service of the same origin, past every cache', async () => {
    const { opinions, asked } = service(() => Response.json(page));

    await opinions.reviews('glasshouse-night');
    await opinions.reviews('a/b?c', 12);
    await opinions.posts('glasshouse-night', 3);

    expect(asked.map(({ url }) => url)).toEqual([
      'https://bivio.test/api/books/glasshouse-night/reviews',
      'https://bivio.test/api/books/a%2Fb%3Fc/reviews?before=12',
      'https://bivio.test/api/books/glasshouse-night/posts?before=3',
    ]);
    for (const { init } of asked) {
      expect(init).toMatchObject({ cache: 'no-store', credentials: 'same-origin' });
    }
  });

  it.each([
    ['an error', () => new Response('{"error":"failed"}', { status: 500 })],
    ['a page', () => new Response('<!doctype html>', { status: 200 })],
    ['something else', () => Response.json({ hello: true })],
    [
      'nothing',
      () => {
        throw new TypeError('offline');
      },
    ],
  ])('fails when the answer is %s', async (_case, answer) => {
    const { opinions } = service(answer);

    await expect(opinions.reviews('glasshouse-night')).rejects.toThrow();
    await expect(opinions.posts('glasshouse-night')).rejects.toThrow();
  });
});

describe('the averages', () => {
  const ratings = { ratings: { a: { average: 4, count: 2 } } };

  it('are asked once for the whole visit, and are then at hand', async () => {
    const { opinions, asked } = service(() => Response.json(ratings));
    expect(opinions.knownRatings()).toBeNull();

    const [one, two] = await Promise.all([opinions.ratings(), opinions.ratings()]);
    await opinions.ratings();

    expect(one).toEqual(ratings.ratings);
    expect(two).toEqual(ratings.ratings);
    expect(opinions.knownRatings()).toEqual(ratings.ratings);
    expect(asked).toHaveLength(1);
  });

  it('are empty, and asked again later, when they cannot be had', async () => {
    let fails = true;
    const { opinions, asked } = service(() => {
      if (fails) {
        return new Response('no', { status: 404 });
      }
      return Response.json(ratings);
    });

    expect(await opinions.ratings()).toEqual({});
    expect(opinions.knownRatings()).toBeNull();
    fails = false;

    expect(await opinions.ratings()).toEqual(ratings.ratings);
    expect(asked).toHaveLength(2);
  });

  it('are not asked for with no network', async () => {
    const { opinions, asked, cut } = service(() => Response.json(ratings));
    cut(true);

    expect(await opinions.ratings()).toEqual({});
    expect(asked).toEqual([]);
  });
});

describe('sending', () => {
  it('posts the submission as JSON', async () => {
    const { opinions, asked } = service(() =>
      Response.json({ status: 'received' }, { status: 202 }),
    );

    expect(await opinions.send('glasshouse-night', sent)).toBe('received');

    expect(asked[0]?.url).toBe('https://bivio.test/api/books/glasshouse-night/opinions');
    expect(asked[0]?.init).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
    });
    expect(JSON.parse(asked[0]?.init.body as string)).toEqual(sent);
  });

  it.each([
    [429, 'limited', 'limited'],
    [429, 'busy', 'busy'],
    [400, 'invalid', 'invalid'],
    [409, 'parent', 'parent'],
    [503, 'paused', 'paused'],
    [403, 'closed', 'closed'],
    [400, 'name', 'name'],
    [400, 'letters', 'letters'],
    [500, 'failed', 'failed'],
    [404, 'unknown', 'failed'],
    [403, 'origin', 'failed'],
  ])('says what an answer %i %s means', async (status, error, outcome) => {
    const { opinions } = service(() => Response.json({ error }, { status }));

    expect(await opinions.send('glasshouse-night', sent)).toBe(outcome);
  });

  it('does not take for received what is not the service saying so', async () => {
    const { opinions } = service(() => new Response('<!doctype html>', { status: 200 }));

    expect(await opinions.send('glasshouse-night', sent)).toBe('failed');
  });

  it('says so with no network, and makes no request then', async () => {
    const { opinions, asked, cut } = service(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await opinions.send('glasshouse-night', sent)).toBe('failed');
    cut(true);

    expect(await opinions.send('glasshouse-night', sent)).toBe('offline');
    expect(asked).toHaveLength(1);
  });
});
