// @vitest-environment node
/** The addresses on `workers.dev` are the same site a second time: search engines leave them out. */
import { describe, expect, it } from 'vitest';
import type { Env } from '../../worker/env';
import { createWorker } from '../../worker/index';

const env = {
  ASSETS: { fetch: async () => new Response('a file', { headers: { 'x-kept': 'yes' } }) },
} as unknown as Env;

const ask = (address: string) => createWorker().fetch(new Request(address), env);

describe('what the worker answers', () => {
  it('on workers.dev is not to be indexed', async () => {
    const response = await ask('https://bivio.someone.workers.dev/a-file');

    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('x-kept')).toBe('yes');
  });

  it('on the official domain is left as it is', async () => {
    const response = await ask('https://bivio.mircoso.com/a-file');

    expect(response.headers.get('x-robots-tag')).toBeNull();
  });
});
