/**
 * The addresses on `workers.dev` are the same site a second time, and are not to be indexed. The
 * files are told so by `public/_headers`, which does not reach what the worker writes.
 */
export function forSearchEngines(request: Request, response: Response): Response {
  if (!new URL(request.url).hostname.endsWith('.workers.dev')) {
    return response;
  }
  const marked = new Response(response.body, response);
  marked.headers.set('x-robots-tag', 'noindex');
  return marked;
}
