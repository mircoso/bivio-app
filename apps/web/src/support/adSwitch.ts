/**
 * The author's switch of the adverts of Google, which puts them out at once for everybody (README,
 * "Switching them off at once"). The server of the app is asked before anything is asked of Google,
 * and again for as long as an advert may be seen. Without a plain yes, in time, they are off.
 *
 * It is asked only where there would be an advert, and told nothing of the reader.
 */

/** After these there is no answer. */
const PATIENCE_MS = 5_000;
/** How often it is asked again. */
const EVERY_MS = 45_000;
/** For how long an answer holds, the time for the next one included: less than a minute. */
const HOLDS_MS = EVERY_MS + 2 * PATIENCE_MS;

/** `unknown` is for as long as an answer is waited for: nothing is shown yet, its room is kept. */
export type SwitchState = 'unknown' | 'on' | 'off';

/** What was answered, and when it was asked for. */
let said: { on: boolean; at: number } | null = null;
let asking: Promise<boolean> | null = null;
let watchers = 0;
let next: number | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** A clock that was put back makes what was said old, not new. */
function within(limit: number): boolean {
  const age = said ? Date.now() - said.at : -1;
  return age >= 0 && age < limit;
}

async function answer(): Promise<boolean> {
  const late = new AbortController();
  const patience = window.setTimeout(() => late.abort(), PATIENCE_MS);
  try {
    const response = await fetch(new URL('api/adverts', document.baseURI), {
      // Neither the browser nor, as it knows nothing of this address, the service worker keeps it.
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: late.signal,
    });
    const body: unknown = response.ok ? await response.json() : null;
    return typeof body === 'object' && body !== null && 'adverts' in body && body.adverts === 'on';
  } catch {
    return false;
  } finally {
    window.clearTimeout(patience);
  }
}

function ask(): Promise<boolean> {
  if (asking) {
    return asking;
  }
  const at = Date.now();
  const mine = answer().then((on) => {
    if (asking === mine) {
      asking = null;
      said = { on, at };
      notify();
      look();
    }
    return on;
  });
  asking = mine;
  return mine;
}

/** Asks, now or when it is time, while somebody is there to see. */
function look() {
  window.clearTimeout(next);
  if (watchers === 0 || !navigator.onLine || document.visibilityState === 'hidden') {
    return;
  }
  if (said && within(EVERY_MS)) {
    next = window.setTimeout(look, said.at + EVERY_MS - Date.now());
  } else {
    void ask();
  }
}

/** The network or the reader is back: what was said before may hold no longer. */
function back() {
  notify();
  look();
}

export const adSwitch = {
  state: (): SwitchState => (said && within(HOLDS_MS) ? (said.on ? 'on' : 'off') : 'unknown'),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Keeps what is known up to date until the function it gives is called. */
  watch() {
    watchers += 1;
    if (watchers === 1) {
      window.addEventListener('online', back);
      document.addEventListener('visibilitychange', back);
    }
    look();
    let watching = true;
    return () => {
      if (!watching) {
        return;
      }
      watching = false;
      watchers -= 1;
      if (watchers === 0) {
        window.removeEventListener('online', back);
        document.removeEventListener('visibilitychange', back);
        window.clearTimeout(next);
      }
    };
  },
  /** Whether they are on, asked for unless it has just been. */
  now: (): Promise<boolean> => (said && within(EVERY_MS) ? Promise.resolve(said.on) : ask()),
  /** Back to how a visit begins: for the tests. */
  reset() {
    said = null;
    asking = null;
    window.clearTimeout(next);
    notify();
  },
};
