/**
 * The page shown is kept after the `#` of the address, so the app works from any folder of any
 * server, and later without one.
 */
import { useSyncExternalStore } from 'react';

const BOOK = /^#\/book\/(.+?)(\/read|\/opinions)?$/;

const subscribe = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/** The page about the app itself. */
export const aboutLink = '#/about';
/** The page of a book: its cover, what it is about, and the way into it. */
export const bookLink = (id: string) => `#/book/${encodeURIComponent(id)}`;
export const readLink = (id: string) => `${bookLink(id)}/read`;
/** What readers thought of a book. */
export const opinionsLink = (id: string) => `${bookLink(id)}/opinions`;

export type BookView = 'about' | 'read';
export type RouteView = BookView | 'opinions';

/**
 * Goes to another screen at once, so that nothing is drawn between what the reader did and the
 * screen it leads to. The address is one of the history, so going back works.
 */
export function navigate(address: string, replace = false): void {
  window.history[replace ? 'replaceState' : 'pushState'](null, '', address);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): { bookId: string | null; view: RouteView; about: boolean } {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const [, id, under] = BOOK.exec(hash) ?? [];
  const view = under === undefined ? 'about' : under === '/read' ? 'read' : 'opinions';
  return { bookId: id === undefined ? null : decode(id), view, about: hash === aboutLink };
}

/** An address typed or cut wrongly stays as it is: it names no book. */
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
