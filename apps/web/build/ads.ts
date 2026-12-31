/** A build with no advertising carries nothing of it, not even its styles. */
import type { Plugin } from 'vite';

export function adsOffPlugin(): Plugin {
  return {
    name: 'bivio-ads-off',
    enforce: 'pre',
    // A style sheet is kept for its own sake, even when nothing of its importer is used.
    load: (id) => (id.endsWith('/src/ui/adSlot.css') ? '' : undefined),
  };
}
