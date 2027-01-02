/** What the build does for the adverts, and for having none. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Plugin } from 'vite';

/** A build with no advertising carries nothing of it, not even its styles. */
export function adsOffPlugin(): Plugin {
  return {
    name: 'bivio-ads-off',
    enforce: 'pre',
    // A style sheet is kept for its own sake, even when nothing of its importer is used.
    load: (id) => (id.endsWith('/src/ui/adSlot.css') ? '' : undefined),
  };
}

/**
 * The policy of the pages of the app when they have adverts of Google. AdSense supports no list of
 * hosts, as its own change, and files served as they are can have no nonce: whatever comes over
 * https is let in where an advert needs it. Without adverts the app declares no policy, so this one
 * only takes away from what is allowed: plugins, another base, forms and frames of other sites.
 */
export const AD_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' https:",
  'frame-src https:',
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/** The addresses in `_headers` that are the app; those of the books are made by `seo.ts`. */
const PAGES = ['/', '/index.html'];
const PAGES_OF_BOOKS = '/libro-*';

/** The text of `_headers` with the policy added to the pages of the app. */
export function withAdPolicy(headers: string, rules = AD_POLICY): string {
  const policy = `  Content-Security-Policy: ${rules}`;
  const lines = headers.split('\n');
  for (const page of PAGES) {
    const at = lines.indexOf(page);
    if (at < 0) {
      throw new Error(`public/_headers has no rule for "${page}" to add the policy to`);
    }
    lines.splice(at + 1, 0, policy);
  }
  return `${lines.join('\n').trimEnd()}\n${PAGES_OF_BOOKS}\n${policy}\n`;
}

/**
 * Writes the policy over the copy of `_headers` that the build makes, and a mark of it in the page.
 * The service worker keeps the page with the headers it came with, and fetches it again only when
 * the page itself has changed: without the mark, whoever has the app would never get a policy that
 * was put right.
 */
export function adPolicyPlugin(file: string, policy = AD_POLICY): Plugin {
  return {
    name: 'bivio-ad-policy',
    apply: 'build',
    generateBundle() {
      const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
      this.emitFile({ type: 'asset', fileName: '_headers', source: withAdPolicy(text, policy) });
    },
    transformIndexHtml: (_html, { filename }) =>
      basename(filename) === 'index.html'
        ? [
            {
              tag: 'meta',
              attrs: {
                name: 'bivio-policy',
                content: createHash('sha256').update(policy).digest('base64url').slice(0, 12),
              },
              injectTo: 'head',
            },
          ]
        : [],
  };
}

/** The number of the unit as it must be: a wrong one would publish places that stay empty. */
export function checkedUnit(slot: string): string {
  if (!/^\d+$/.test(slot)) {
    throw new Error(`AD_SLOT in src/support/ads.ts must be digits alone, and is "${slot}"`);
  }
  return slot;
}
