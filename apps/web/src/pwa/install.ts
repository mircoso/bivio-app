/**
 * The invitation to install the app. Where the browser can install it, it says so with an event and
 * its own dialog is opened from the page; on iOS the reader is told how.
 */

/** `offer`: the browser can install. `ios`: the reader is told how. */
export type InstallState = 'hidden' | 'offer' | 'ios';

export interface Install {
  subscribe: (listener: () => void) => () => void;
  snapshot: () => InstallState;
  /** Opens the browser's dialog. */
  accept: () => Promise<void>;
  /** The reader does not want to be asked again on this device. */
  dismiss: () => void;
}

export interface InstallEnvironment {
  target: EventTarget;
  /** The app is already running installed. */
  standalone: boolean;
  ios: boolean;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
}

/** Not yet part of the standard, so not of the types either. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

const DISMISSED = 'bivio.install';

export function createInstall({ target, standalone, ios, storage }: InstallEnvironment): Install {
  const dismissedBefore = () => {
    try {
      return storage?.getItem(DISMISSED) === 'dismissed';
    } catch {
      return false;
    }
  };

  let wanted = !standalone && !dismissedBefore();
  let state: InstallState = wanted && ios ? 'ios' : 'hidden';
  let offered: InstallPromptEvent | null = null;
  const listeners = new Set<() => void>();

  const set = (next: InstallState) => {
    if (state !== next) {
      state = next;
      listeners.forEach((listener) => listener());
    }
  };

  target.addEventListener('beforeinstallprompt', (event) => {
    if (!wanted) {
      return;
    }
    // The browser's own banner gives way to the invitation in the page.
    event.preventDefault();
    offered = event as InstallPromptEvent;
    set('offer');
  });
  target.addEventListener('appinstalled', () => {
    wanted = false;
    set('hidden');
  });

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => state,
    async accept() {
      const event = offered;
      // The event opens one dialog only.
      offered = null;
      if (event) {
        set('hidden');
        await event.prompt();
      }
    },
    dismiss() {
      wanted = false;
      offered = null;
      try {
        storage?.setItem(DISMISSED, 'dismissed');
      } catch {
        // Nothing to do: it stays away for this visit.
      }
      set('hidden');
    },
  };
}

const INSTALLED_MODES = ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay'];

export function isStandalone(window: {
  matchMedia?: (query: string) => { matches: boolean };
  navigator: object;
}): boolean {
  const { navigator } = window;
  // Safari on iOS has its own way of saying it.
  const fromHomeScreen = 'standalone' in navigator && navigator.standalone === true;
  return (
    fromHomeScreen ||
    INSTALLED_MODES.some((mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches)
  );
}

export function isIos(navigator: { userAgent: string; maxTouchPoints: number }): boolean {
  const { userAgent, maxTouchPoints } = navigator;
  // An iPad asks for desktop pages by calling itself a Mac, which has no touch screen.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}
