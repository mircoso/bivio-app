/** The requests of books and pictures: none of them may be left waiting for ever. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequests, PATIENCE } from './requests';

afterEach(() => vi.useRealTimers());

/** A network that never answers, unless the request is given up. */
const silent: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('Given up', 'AbortError')),
    );
  });

/** What has become of a request so far. */
function watch(request: Promise<unknown>) {
  const seen = { state: 'waiting' };
  request.then(
    () => (seen.state = 'answered'),
    () => (seen.state = 'given up'),
  );
  return seen;
}

describe('a request of a book or a picture', () => {
  it('brings the whole of what is answered, with its status and type', async () => {
    const requests = createRequests(async () => {
      return new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } });
    });

    const response = await requests.fetch('https://example.org/a.svg');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml');
    expect(await response.text()).toBe('<svg/>');
  });

  it('passes on how it is to be made', async () => {
    const asked = vi.fn<typeof fetch>(async () => new Response(''));

    await createRequests(asked).fetch('https://example.org/a.svg', { cache: 'reload' });

    expect(asked.mock.calls[0]?.[1]?.cache).toBe('reload');
  });

  it('is given up when nothing comes for too long', async () => {
    vi.useFakeTimers();
    const seen = watch(createRequests(silent).fetch('https://example.org/a.svg'));

    await vi.advanceTimersByTimeAsync(PATIENCE - 1);
    expect(seen.state).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);

    expect(seen.state).toBe('given up');
  });

  it('is given up, with every other, when told to; later ones are not', async () => {
    const requests = createRequests(silent);
    const first = watch(requests.fetch('https://example.org/a.svg'));
    const second = watch(requests.fetch('https://example.org/b.svg'));

    requests.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const later = watch(requests.fetch('https://example.org/c.svg'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect([first.state, second.state, later.state]).toEqual(['given up', 'given up', 'waiting']);
  });
});
