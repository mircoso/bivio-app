/**
 * What runs on the server: the routes under `/api/`, those of the opinions and those of the
 * moderation, the moderation page, and the books that are not part of the app (`books.ts`). Every other address is the app's files, answered as they are
 * without it; the configuration (`wrangler.jsonc`) runs this first for those addresses alone, so a
 * file that is there never reaches it.
 */
import { APART } from '../src/books/shared';
import { createApi } from './api';
import { createBooks } from './books';
import type { Env } from './env';
import { forSearchEngines } from './indexing';
import { createModeration } from './moderation';
import { nothing } from './nothing';

export function createWorker({ now = Date.now }: { now?: () => number } = {}) {
  const books = createBooks(now);
  const api = createApi({ now, books });
  const moderation = createModeration({ now, books });

  const answer = async (request: Request, env: Env): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/moderation/')) {
      return api(request, env, moderation.api);
    }
    if (pathname.startsWith('/api/')) {
      return api(request, env);
    }
    if (/^\/modera(tion|zione)/.test(pathname)) {
      return (await moderation.page(request, env)) ?? nothing(request, env);
    }
    if (pathname.startsWith(`/${APART}`)) {
      return books.file(request, env);
    }
    // A file that is not there, asked for by the app: answered as the hosting answers it.
    return env.ASSETS.fetch(request);
  };

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      return forSearchEngines(request, await answer(request, env));
    },
  };
}

export default createWorker();
