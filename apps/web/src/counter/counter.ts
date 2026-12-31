/**
 * Anonymous count of visits with GoatCounter (https://www.goatcounter.com): no cookies, nothing
 * kept on the device for it, and only the names written here: that the app was opened or installed,
 * the id of a book that was opened or read to an ending, and that the link to donate was used.
 * Never texts, names, choices or saved games, nor anything of the screen.
 *
 * It counts on the official site only, never while the browser asks not to be tracked or the reader
 * has switched it off. A count that cannot be sent is lost: nothing is queued, and nothing here
 * throws or is waited for.
 */
import type { Counter } from './deferred';
import { createPreference, type Preference, type RefusingWindow } from './preference';
import { countsOn, type CounterSettings } from './settings';

/** The site on GoatCounter is the author's, for more than this app: its names all start so. */
const PREFIX = '/bivio';

/** What is read of the browser. */
export interface CountedWindow extends RefusingWindow {
  location: { hostname: string; origin: string };
  document: { referrer: string };
}

export interface CounterEnvironment extends CounterSettings {
  window: CountedWindow;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** What the reader has chosen, when something else already keeps it. */
  preference?: Preference;
  /** Makes the request: a picture that is never shown. */
  send?: (address: string) => void;
}

const asPicture = (address: string) => {
  new Image().src = address;
};

/** The origin of another site the reader came from: never the page, nor the app itself. */
function cameFrom(
  { document, location }: CountedWindow,
  official: readonly string[],
): string | null {
  try {
    const { protocol, origin, hostname } = new URL(document.referrer);
    const web = protocol === 'https:' || protocol === 'http:';
    return web && origin !== location.origin && !official.includes(hostname) ? origin : null;
  } catch {
    return null;
  }
}

export function createCounter({
  endpoint,
  officialHosts,
  window,
  storage,
  preference = createPreference(window, storage),
  send = asPicture,
}: CounterEnvironment): Counter {
  const active = countsOn({ endpoint, officialHosts }, window.location.hostname);

  const count = (path: string, title: string, details: Record<string, string>) => {
    try {
      if (
        !active ||
        preference.browserRefuses() ||
        preference.excluded() ||
        window.navigator.onLine === false
      ) {
        return;
      }
      const params = new URLSearchParams({
        p: path,
        t: title,
        ...details,
        // So that no request is answered by what the browser has kept of an earlier one.
        rnd: Math.random().toString(36).slice(2, 7),
      });
      send(`${endpoint}?${params}`);
    } catch {
      // Counting must never get in the way.
    }
  };

  const event = (name: string) => count(`${PREFIX}/${name}`, `${PREFIX}/${name}`, { e: 'true' });

  return {
    ...preference,
    active,
    visit(installed) {
      const origin = cameFrom(window, officialHosts);
      count(
        `${PREFIX}/${installed ? 'installed-app' : ''}`,
        installed ? 'Installed app' : 'Web page',
        origin === null ? {} : { r: origin },
      );
    },
    installed: () => event('install'),
    opened: (bookId) => event(`open/${bookId}`),
    ended: (bookId) => event(`ending/${bookId}`),
    donate: () => event('donate'),
  };
}
