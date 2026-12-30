import { describe, expect, it, vi } from 'vitest';
import { createUpdates } from './updates';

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
  postMessage(message: unknown) {
    this.messages.push(message);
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
  const updates = createUpdates({
    container: container as unknown as ServiceWorkerContainer,
    reload,
  });
  await updates.register();
  return { container, registration: container.registration, reload, updates };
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
    const { container, registration, reload, updates } = await start();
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
    expect(reload).toHaveBeenCalledTimes(1);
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
    });

    await updates.register();
    await updates.apply();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('can only reload where there are no service workers', async () => {
    const reload = vi.fn();
    const updates = createUpdates({ container: undefined, reload });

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
