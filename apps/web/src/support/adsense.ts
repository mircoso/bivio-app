/**
 * Google's script, brought only when a place for its adverts is drawn, or when the reader asks to
 * change what they chose. The message of consent comes with it, and is shown by it before any
 * advert where the law asks for one.
 */
import { ADS } from './ads';
import { adSwitch } from './adSwitch';

const SCRIPT = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
/** After these it is as if it could not be had. */
const PATIENCE_MS = 10_000;

/** `failed` is for the rest of the visit: refused, blocked, or never answered. */
export type ScriptState = 'idle' | 'loading' | 'ready' | 'failed';

declare global {
  interface Window {
    adsbygoogle?: { push: (unit: object) => unknown };
    googlefc?: {
      callbackQueue?: { push: (call: { CONSENT_API_READY: () => void }) => unknown };
      showRevocationMessage?: () => void;
    };
  }
}

let state: ScriptState = 'idle';
/** In the page since it was asked for, whatever became of it, unless it was refused. */
let script: HTMLScriptElement | null = null;
const listeners = new Set<() => void>();
/** Stops the wait for the script, for `reset`. */
let stopWaiting = () => {};

function become(next: ScriptState) {
  if (state !== next) {
    state = next;
    listeners.forEach((listener) => listener());
  }
}

/** Runs something when the message of consent can be asked for, now or later. */
function whenConsentReady(run: () => void) {
  const fc = (window.googlefc ??= {});
  (fc.callbackQueue ??= [] as object[]).push({ CONSENT_API_READY: run });
}

/** Whoever asks for it, nothing is asked of Google without the author's switch. */
function load() {
  if (state !== 'idle' || adSwitch.state() !== 'on') {
    return;
  }
  become('loading');
  const asked = document.createElement('script');
  script = asked;
  const settle = (next: ScriptState) => {
    window.clearTimeout(patience);
    if (state === 'loading') {
      become(next);
    }
  };
  const patience = window.setTimeout(() => settle('failed'), PATIENCE_MS);
  stopWaiting = () => window.clearTimeout(patience);
  asked.async = true;
  asked.crossOrigin = 'anonymous';
  asked.src = `${SCRIPT}?client=${ADS.adsense.client}`;
  asked.onload = () => settle('ready');
  asked.onerror = () => {
    asked.remove();
    script = null;
    settle('failed');
  };
  document.head.append(asked);
}

export const adsense = {
  state: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  load,
  /** What was brought is of no use: its adverts are kept out of the page. */
  block: () => become('failed'),
  /** Whether the script is in this page, or on its way to it: only another page is without. */
  alive: () => script !== null,
  /** Goes on in a page without it, at the same address. */
  reload: () => window.location.reload(),
  /**
   * Asks Google to show the message of consent again; false when it cannot be had. It does not
   * depend on the adverts: those may have been given up, and the message be there.
   *
   * `left` is for when the screen it is asked from is no longer there: the next one may be of a book
   * for children, so from then on nothing is asked, nor shown.
   */
  async review(left: AbortSignal): Promise<boolean> {
    if (left.aborted || !navigator.onLine || (state === 'failed' && script === null)) {
      return false;
    }
    load();
    return new Promise((resolve) => {
      let late = false;
      const patience = window.setTimeout(() => {
        late = true;
        resolve(false);
      }, PATIENCE_MS);
      whenConsentReady(() => {
        window.clearTimeout(patience);
        if (late || left.aborted) {
          resolve(false);
          return;
        }
        const there = window.googlefc?.showRevocationMessage !== undefined;
        window.googlefc?.showRevocationMessage?.();
        resolve(there);
      });
    });
  },
  /** Back to how a visit begins: for the tests. */
  reset() {
    stopWaiting();
    script = null;
    become('idle');
  },
};
