/**
 * New versions of the app. A new service worker arrives beside the one in charge and waits: the
 * reader is asked before it takes over, so no page is swapped under their hands. Games are written
 * after every action and are not touched by any of this.
 */

/**
 * `available`: a new version is waiting to be brought in. `held`: the reader has asked for it, and it
 * cannot come in while other windows of the app are open. `replaced`: this page is older than what
 * the device now runs, and must be reloaded before anything else is done with it.
 */
export type UpdateState = 'current' | 'available' | 'held' | 'replaced';

/**
 * How long a version asked for is given to start coming in, in milliseconds: it takes a few hundredths
 * of a second. Browsers made from Chromium up to 160 can take half a minute more, or for ever with
 * the tools of the developer open, when anything is asked of the worker in charge at the very moment
 * it is being stopped: it is started again, and nobody stops it any longer
 * (https://crbug.com/565375480). Letting it in again does nothing; what does is that no page is left
 * for the older worker to look after.
 */
export const PATIENCE = 1_000;
/** How long the worker has to say how many windows are open, in milliseconds. */
const ANSWER = 1_000;
/** How long what is being written is waited for before leaving the page, in milliseconds. */
const WRITING = 3_000;
/** After how long a page that was to be left, and is still there, is given back to the reader. */
const LEAVING = 5_000;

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
  /**
   * Leaves the app for `updating.html`, which asks for nothing, and which comes back here once the
   * new version is in. Reloading would do as much, but the page would be the older one, and its
   * files gone.
   */
  stepAside: () => void;
  /**
   * Whether the page takes nothing more from the reader. A page being left is still shown for a
   * moment: a choice made then would be seen, and gone with the page before it is written.
   */
  still: (still: boolean) => void;
}

/** How many windows of the app are open: the worker that waits sees them all. */
const windowsOpen = (worker: ServiceWorker) =>
  new Promise<number>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const done = (count: number) => {
      clearTimeout(late);
      port1.close();
      resolve(count);
    };
    const late = setTimeout(() => done(1), ANSWER);
    port1.onmessage = ({ data }) => done(Number(data));
    worker.postMessage({ type: 'WINDOWS' }, [port2]);
  });

export function createUpdates({ container, reload, stepAside, still }: UpdateEnvironment): Updates {
  let state: UpdateState = 'current';
  let registration: ServiceWorkerRegistration | undefined;
  /** The reader of this page has asked for the new version. */
  let asked = false;
  let reloaded = false;
  /** Waits until all that the reader did is written. */
  let written: (() => Promise<void>) | undefined;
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
  /** Nothing the reader has seen happen is lost with the page. */
  const leave = async (go: () => void) => {
    still(true);
    if (written) {
      let late: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        written(),
        new Promise<void>((resolve) => (late = setTimeout(resolve, WRITING))),
      ]);
      clearTimeout(late);
    }
    go();
    setTimeout(() => still(false), LEAVING);
  };
  const reloadOnce = () => {
    if (!reloaded) {
      reloaded = true;
      void leave(reload);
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

  /** The version asked for has not come in. */
  const makeWay = async (worker: ServiceWorker) => {
    const waits = () => worker.state === 'installed' && !reloaded;
    if (!waits()) {
      return;
    }
    const others = (await windowsOpen(worker)) > 1;
    if (others && waits() && state !== 'replaced') {
      // The reader goes on meanwhile: should it come in later, the page is not to be reloaded.
      asked = false;
      set('held');
      return;
    }
    if (waits()) {
      // Not the end of this page: should the version come in before it has gone, it is reloaded.
      await leave(() => waits() && stepAside());
    }
  };

  const skipWaiting = (worker: ServiceWorker) => {
    const send = () => {
      worker.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => void makeWay(worker), PATIENCE);
    };
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        send();
      } else if (asked && (worker.state === 'activated' || worker.state === 'redundant')) {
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
      written = settled;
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
