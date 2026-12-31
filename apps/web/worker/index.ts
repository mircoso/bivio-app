/**
 * What runs on the server: the routes of the opinions under `/api/`. Every other address is the
 * app's files, answered as they are without it; the configuration (`wrangler.jsonc`) runs this
 * first for `/api/*` alone, so a file that is there never reaches it.
 */
import { createApi } from './api';
import type { Env } from './env';

const api = createApi();

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return new URL(request.url).pathname.startsWith('/api/')
      ? api(request, env)
      : // A file that is not there, asked for by the app: answered as the hosting answers it.
        env.ASSETS.fetch(request);
  },
};
