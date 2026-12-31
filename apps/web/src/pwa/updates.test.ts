import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUpdates, PATIENCE } from './updates';

type Listener = () => void;

/** Just enough of an event target for the objects of service workers. */
class Target {
  private readonly listeners = new Map<string, Listener[]>();
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  emit(type: string) {
    this.listeners.get(type)?.forEach((listener) => listener());
  }
}

class Worker extends Target {
  readonly messages: unknown[] = [];
  constructor(public state: ServiceWorkerState) {
    super();
  }
  /** The windows of the app that are open, which only the worker can count; null: no answer. */
  windows: number | null = 1;
  postMessage(message: { type: string }, [port]: MessagePort[] = []) {
    this.messages.push(message);
    if (message.type === 'WINDOWS' && this.windows !== null) {
      port?.postMessage(this.windows);
    }
  }
  become(state: ServiceWorkerState) {
    this.state = state;
    this.emit('statechange');
  }
}

class Registration extends Target {
  installing: Worker | null = null;
  waiting: Worker | null = null;
  active: Worker | null = null;
  update = vi.fn(async () => undefined);
  /** A new version starts to arrive. */
  find(): Worker {
    const worker = new Worker('installing');
    this.installing = worker;
    this.emit('updatefound');
    return worker;
  }
  /** It has arrived, and waits for its turn. */
  wait(worker: Worker) {
    this.installing = null;
    this.waiting = worker;
    worker.become('installed');
  }
}

class Container extends Target {
  controller: Worker | null;
  readonly registration = new Registration();
  register = vi.fn(async () => this.registration);
  constructor(installed: boolean) {
    super();
    this.controller = installed ? new Worker('activated') : null;
  }
  takeOver(worker: Worker) {
    this.controller = worker;
    this.emit('controllerchange');
  }
}

async function start(installed = true, prepare?: (registration: Registration) => void) {
  const container = new Container(installed);
  prepare?.(container.registration);
  const reload = vi.fn();
  const stepAside = vi.fn();
  const still = vi.fn();
  const updates = createUpdates({
    container: container as unknown as ServiceWorkerContainer,
    reload,
    stepAside,
    still,
  });
  await updates.register();
  return { container, registration: container.registration, reload, stepAside, still, updates };
}

describe('new versions of the app', () => {
  it('registers the worker beside the page, whatever folder that is in', async () => {
    const { container } = await start();

    expect(container.register).toHaveBeenCalledWith('./sw.js', { scope: './' });
  });

  it('says nothing on the first visit, when the app is kept for the first time', async () => {
    const { container, registration, reload, updates } = await start(false);

    const worker = registration.find();
    registration.wait(worker);
    container.takeOver(worker);

    expect(updates.snapshot()).toBe('current');
    expect(reload).not.toHaveBeenCalled();
  });

  it('proposes a version that has arrived, without taking over', async () => {
    const { registration, reload, updates } = await start();
    const heard = vi.fn();
    updates.subscribe(heard);

    const worker = registration.find();
    expect(updates.snapshot()).toBe('current');
    registration.wait(worker);

    expect(updates.snapshot()).toBe('available');
    expect(heard).toHaveBeenCalled();
    expect(worker.messages).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('proposes one that was already waiting when the page was opened', async () => {
    const { updates } = await start(true, (registration) => {
      registration.waiting = new Worker('installed');
    });

    expect(updates.snapshot()).toBe('available');
  });

  it('proposes one that was still arriving when the page was opened', async () => {
    const arriving = new Worker('installing');
    const { registration, updates } = await start(true, (found) => {
      found.installing = arriving;
    });
    expect(updates.snapshot()).toBe('current');

    registration.wait(arriving);

    expect(updates.snapshot()).toBe('available');
  });

  it('brings it in when asked, once everything is written, and reloads once', async () => {
    const { container, registration, reload, still, updates } = await start();
    const worker = registration.find();
    registration.wait(worker);
    let written = () => {};
    const settled = () => new Promise<void>((resolve) => (written = resolve));

    const applied = updates.apply(settled);
    await Promise.resolve();
    expect(worker.messages).toEqual([]);
    written();
    await applied;

    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(reload).not.toHaveBeenCalled();
    container.takeOver(worker);
    worker.become('activated');
    // What the reader did since is written too, and nothing more is done: it would be shown and lost.
    expect(still).toHaveBeenLastCalledWith(true);
    expect(reload).not.toHaveBeenCalled();
    written();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(updates.snapshot()).not.toBe('replaced');
  });

  it('reloads when the new version starts in a page no worker was looking after', async () => {
    const { registration, reload, updates } = await start(false);
    const worker = registration.find();
    registration.wait(worker);

    await updates.apply();
    worker.become('activated');

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('says so when another window has brought a new version in', async () => {
    const { container, reload, updates } = await start();

    container.takeOver(new Worker('activated'));

    expect(updates.snapshot()).toBe('replaced');
    expect(reload).not.toHaveBeenCalled();
    await updates.apply();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('also after a first visit, once a later version takes over', async () => {
    const { container, updates } = await start(false);

    container.takeOver(new Worker('activated'));
    container.takeOver(new Worker('activated'));

    expect(updates.snapshot()).toBe('replaced');
  });

  it('keeps saying so when a further version arrives', async () => {
    const { registration, updates } = await start();

    updates.replaced();
    registration.wait(registration.find());

    expect(updates.snapshot()).toBe('replaced');
  });

  /** A page reloaded by force: a worker is at work, but it was passed by and looks after nobody. */
  const forced = (prepare?: (registration: Registration) => void) =>
    start(false, (registration) => {
      registration.active = new Worker('activated');
      prepare?.(registration);
    });

  it('stops a page reloaded by force too, when another window takes a new version', async () => {
    const { container, updates, reload } = await forced();

    container.takeOver(new Worker('activated'));

    expect(updates.snapshot()).toBe('replaced');
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not take the worker already there, claiming that page, for a new one', async () => {
    const { container, registration, updates } = await forced();

    container.takeOver(registration.active as Worker);

    expect(updates.snapshot()).toBe('current');
    container.takeOver(new Worker('activated'));
    expect(updates.snapshot()).toBe('replaced');
  });

  it('proposes a new version to a page reloaded by force', async () => {
    const { container, registration, updates, reload } = await forced();
    const worker = registration.find();
    registration.wait(worker);
    expect(updates.snapshot()).toBe('available');

    await updates.apply();
    container.takeOver(worker);

    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('proposes to it one that was already waiting', async () => {
    const { updates } = await forced((registration) => {
      registration.waiting = new Worker('installed');
    });

    expect(updates.snapshot()).toBe('available');
  });

  it('looks for a new version before reloading a page that must be reloaded', async () => {
    const { registration, reload, updates } = await start();
    const worker = new Worker('installed');
    registration.update.mockImplementation(async () => {
      registration.waiting = worker;
      return undefined;
    });
    updates.replaced();

    await updates.apply();

    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    worker.become('activated');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads anyway when no new version can be looked for', async () => {
    const { registration, reload, updates } = await start();
    registration.update.mockRejectedValue(new TypeError('offline'));

    await updates.apply();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('looks for new versions when asked, and does not mind being offline', async () => {
    const { registration, updates } = await start();
    registration.update.mockRejectedValue(new TypeError('offline'));

    await updates.check();

    expect(registration.update).toHaveBeenCalled();
  });

  it('does without where registering gives nothing back', async () => {
    const container = new Container(false);
    container.register.mockResolvedValue(undefined as unknown as Registration);
    const reload = vi.fn();
    const updates = createUpdates({
      container: container as unknown as ServiceWorkerContainer,
      reload,
      stepAside: vi.fn(),
      still: vi.fn(),
    });

    await updates.register();
    await updates.apply();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('can only reload where there are no service workers', async () => {
    const reload = vi.fn();
    const updates = createUpdates({
      container: undefined,
      reload,
      stepAside: vi.fn(),
      still: vi.fn(),
    });

    await updates.register();
    await updates.apply();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  // The worker in charge cannot make way while a request of its own is still unanswered.
  it('has the worker in charge give up its requests before the new one takes its place', async () => {
    const { container, registration, updates } = await start();
    const inCharge = container.controller as Worker;
    const worker = registration.find();
    registration.wait(worker);

    await updates.apply();

    expect(inCharge.messages).toEqual([{ type: 'RELEASE' }]);
    expect(worker.messages).toEqual([{ type: 'SKIP_WAITING' }]);
  });
});

/** The new version was let in, and the browser has not brought it in: see `updates.ts`. */
describe('a new version the browser holds back', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => void vi.useRealTimers());

  async function heldBack(windows: number | null, settled?: () => Promise<void>) {
    const started = await start();
    const worker = started.registration.find();
    started.registration.wait(worker);
    worker.windows = windows;
    await started.updates.apply(settled);
    /** Lets time pass, and the answer of the worker arrive. */
    const pass = async (time: number) => {
      await vi.advanceTimersByTimeAsync(time);
      for (let turn = 0; turn < 10; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    return { ...started, worker, pass };
  }

  it('is given a moment, then the page steps aside for it', async () => {
    const { pass, stepAside, reload } = await heldBack(1);

    await pass(PATIENCE - 1);
    expect(stepAside).not.toHaveBeenCalled();
    await pass(1);

    expect(stepAside).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('has the page step aside only once what the reader did meanwhile is written', async () => {
    let written = () => {};
    const settled = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockImplementation(() => new Promise<void>((resolve) => (written = resolve)));
    const { pass, stepAside, still } = await heldBack(1, settled);

    await pass(PATIENCE - 1);
    expect(still).not.toHaveBeenCalled();
    await pass(1);
    // Nothing more is taken from the reader before the last look at what is to be written.
    expect(still).toHaveBeenLastCalledWith(true);
    expect(still.mock.invocationCallOrder[0]).toBeLessThan(
      settled.mock.invocationCallOrder[1] as number,
    );
    expect(stepAside).not.toHaveBeenCalled();
    written();
    await pass(0);

    expect(stepAside).toHaveBeenCalledTimes(1);
  });

  it('does not wait for ever for what is being written', async () => {
    const settled = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockReturnValue(new Promise<void>(() => undefined));
    const { pass, stepAside } = await heldBack(1, settled);

    await pass(PATIENCE);
    await pass(10_000);

    expect(stepAside).toHaveBeenCalledTimes(1);
  });

  it('gives the page back to the reader if it is still there after a while', async () => {
    const { pass, stepAside, still } = await heldBack(1);
    await pass(PATIENCE);
    expect(stepAside).toHaveBeenCalledTimes(1);
    expect(still).toHaveBeenLastCalledWith(true);

    await pass(10_000);

    expect(still).toHaveBeenLastCalledWith(false);
  });

  it('has the page reloaded if it comes in before the page has gone', async () => {
    const { container, pass, reload, stepAside, worker } = await heldBack(1);
    await pass(PATIENCE);
    expect(stepAside).toHaveBeenCalledTimes(1);

    container.takeOver(worker);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves the page alone when it comes in by itself', async () => {
    const { container, pass, reload, stepAside, worker } = await heldBack(1);

    worker.become('activating');
    container.takeOver(worker);
    await pass(PATIENCE);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(stepAside).not.toHaveBeenCalled();
  });

  it('is told to be held back by the other windows, and nothing is reloaded', async () => {
    const { pass, reload, stepAside, updates } = await heldBack(2);

    await pass(PATIENCE);

    expect(updates.snapshot()).toBe('held');
    expect(stepAside).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('comes in once it is asked again, though a window just closed is still counted', async () => {
    const { pass, stepAside, updates, worker } = await heldBack(2);
    await pass(PATIENCE);

    await updates.apply();
    await pass(PATIENCE / 2);
    worker.windows = 1;
    await pass(PATIENCE / 2);

    expect(stepAside).toHaveBeenCalledTimes(1);
  });

  it('does not reload under the hands of who went on reading, when it comes in later', async () => {
    const { container, pass, reload, updates, worker } = await heldBack(2);
    await pass(PATIENCE);

    container.takeOver(worker);
    worker.become('activated');

    expect(updates.snapshot()).toBe('replaced');
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not wait for ever to know which windows are open', async () => {
    const { pass, stepAside } = await heldBack(null);

    await pass(PATIENCE);
    await pass(PATIENCE);

    expect(stepAside).toHaveBeenCalledTimes(1);
  });

  it('never keeps an outdated page from being reloaded', async () => {
    const { pass, stepAside, updates } = await heldBack(2);
    updates.replaced();

    await pass(PATIENCE);

    expect(stepAside).toHaveBeenCalledTimes(1);
  });
});
