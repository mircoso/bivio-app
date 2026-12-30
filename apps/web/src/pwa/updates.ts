/**
 * New versions of the app. A new service worker arrives beside the one in charge and waits: the
 * reader is asked before it takes over, so no page is swapped under their hands. Games are written
 * after every action and are not touched by any of this.
 */

/**
 * `available`: a new version is waiting to be brought in. `replaced`: this page is older than what
 * the device now runs, and must be reloaded before anything else is done with it.
 */
export type UpdateState = 'current' | 'available' | 'replaced';

export interface Updates {
  subscribe: (listener: () => void) => () => void;
  snapshot: () => UpdateState;
  /** Keeps the app on the device, where the browser can. */
  register: () => Promise<void>;
  /** Looks for a new version. */
  check: () => Promise<void>;
  /** Brings in the new version, after `settled`, and reloads the page. */
  apply: (settled?: () => Promise<void>) => Promise<void>;
  /** Something else than a worker has shown this page to be out of date. */
  replaced: () => void;
}

export interface UpdateEnvironment {
  /** Undefined where there are no service workers, and in development. */
  container: ServiceWorkerContainer | undefined;
  reload: () => void;
}

export function createUpdates({ container, reload }: UpdateEnvironment): Updates {
  let state: UpdateState = 'current';
  let registration: ServiceWorkerRegistration | undefined;
  /** The reader of this page has asked for the new version. */
  let asked = false;
  let reloaded = false;
  let controller = container?.controller ?? null;
  /**
   * The worker that was at work when this page registered. A page reloaded by force has no
   * controller although there is one: what takes over later is as much news to it as to any other.
   * On a first visit there is none yet.
   */
  let atWork: ServiceWorker | null = null;
  const listeners = new Set<() => void>();

  const set = (next: UpdateState) => {
    // Nothing that arrives later makes an outdated page current again.
    if (state !== next && state !== 'replaced') {
      state = next;
      listeners.forEach((listener) => listener());
    }
  };
  const reloadOnce = () => {
    if (!reloaded) {
      reloaded = true;
      reload();
    }
  };

  container?.addEventListener('controllerchange', () => {
    const before = controller ?? atWork;
    controller = container.controller;
    if (asked) {
      reloadOnce();
    } else if (before && before !== controller) {
      // Without one before, this is the first worker taking charge of its first page.
      set('replaced');
    }
  });

  /** A worker that is on its way is proposed once it has arrived beside one in charge. */
  const follow = (worker: ServiceWorker | null) => {
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && (controller ?? atWork)) {
        set('available');
      }
    });
  };

  const skipWaiting = (worker: ServiceWorker) => {
    const send = () => worker.postMessage({ type: 'SKIP_WAITING' });
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        send();
      } else if (worker.state === 'activated' || worker.state === 'redundant') {
        reloadOnce();
      }
    });
    if (worker.state === 'installed') {
      send();
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => state,
    async register() {
      if (!container) {
        return;
      }
      try {
        registration = await container.register('./sw.js', { scope: './' });
      } catch (error) {
        console.warn('The app cannot be kept for reading offline', error);
        return;
      }
      // A browser that has service workers switched off may give nothing back.
      if (!registration) {
        return;
      }
      atWork = registration.active;
      if (registration.waiting && (controller ?? atWork)) {
        set('available');
      }
      follow(registration.installing);
      registration.addEventListener('updatefound', () => follow(registration?.installing ?? null));
    },
    async check() {
      // Offline, there is nothing new to be had.
      await registration?.update().catch(() => undefined);
    },
    async apply(settled) {
      await settled?.();
      if (!registration?.waiting) {
        await registration?.update().catch(() => undefined);
      }
      const worker = registration?.waiting ?? registration?.installing;
      if (!worker) {
        reloadOnce();
        return;
      }
      asked = true;
      // The one in charge stays while it waits for the network: the new one could not come in.
      container?.controller?.postMessage({ type: 'RELEASE' });
      skipWaiting(worker);
    },
    replaced: () => set('replaced'),
  };
}
