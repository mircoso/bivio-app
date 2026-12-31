/** How an address with nothing at it is answered: as the hosting of the files does. */
import type { Env } from './env';

/** No build has this file. */
const NOTHING = '/there-is-nothing-here';

export const nothing = (request: Request, env: Env) =>
  env.ASSETS.fetch(new Request(new URL(NOTHING, request.url), request));
