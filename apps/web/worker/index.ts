/**
 * What runs on the server: the routes under `/api/`, those of the opinions and those of their
 * moderation, and the moderation page. Every other address is the app's files, answered as they are
 * without it; the configuration (`wrangler.jsonc`) runs this first for those addresses alone, so a
 * file that is there never reaches it.
 */
import { createApi } from './api';
import type { Env } from './env';
import { createModeration } from './moderation';

/** What the addresses of the page are answered as when it is not there: no build has this file. */
const NOTHING = '/there-is-nothing-here';

export function createWorker(options: { now?: () => number } = {}) {
  const api = createApi(options);
  const moderation = createModeration(options);

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith('/api/moderation/')) {
        return api(request, env, moderation.api);
      }
      if (pathname.startsWith('/api/')) {
        return api(request, env);
      }
      if (/^\/modera(tion|zione)/.test(pathname)) {
        return (
          (await moderation.page(request, env)) ??
          env.ASSETS.fetch(new Request(new URL(NOTHING, request.url), request))
        );
      }
      // A file that is not there, asked for by the app: answered as the hosting answers it.
      return env.ASSETS.fetch(request);
    },
  };
}

export default createWorker();
