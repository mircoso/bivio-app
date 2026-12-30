/**
 * The requests of books and pictures, shared by the page and by the service worker. None of them
 * is left waiting for ever: a worker with one still open cannot make way for a new version, and an
 * opening cannot end.
 */

/** Long enough for the heaviest picture on a slow connection. */
export const PATIENCE = 60_000;

export interface Requests {
  /** Answers with all of the body already here, or fails. */
  fetch: (input: RequestInfo, init?: RequestInit) => Promise<Response>;
  /** Gives up every request still on its way. */
  release: () => void;
}

/** A status that must not come with a body. */
const EMPTY = [101, 204, 205, 304];

export function createRequests(fetcher: typeof fetch, patience = PATIENCE): Requests {
  const open = new Set<AbortController>();
  return {
    async fetch(input, init) {
      const controller = new AbortController();
      const late = setTimeout(() => controller.abort(), patience);
      open.add(controller);
      try {
        const response = await fetcher(input, { ...init, signal: controller.signal });
        const body = await response.blob();
        return new Response(EMPTY.includes(response.status) ? null : body, response);
      } finally {
        clearTimeout(late);
        open.delete(controller);
      }
    },
    release() {
      open.forEach((controller) => controller.abort());
    },
  };
}
