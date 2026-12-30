import { describe, expect, it, vi } from 'vitest';
import { memoryStore, type SaveStore } from './store';
import { trackWrites } from './track';

/** A store whose writes fail while the test says so. */
function unreliable() {
  const inner = memoryStore();
  const state = { broken: false };
  const store: SaveStore = {
    read: inner.read,
    write: (id, changes) =>
      state.broken ? Promise.reject(new Error('No room')) : inner.write(id, changes),
  };
  return { store, state };
}

describe('the writes of a store', () => {
  it('are reported as failing from one that fails until one that works', async () => {
    const { store, state } = unreliable();
    const tracked = trackWrites(store);
    const heard = vi.fn();
    tracked.subscribe(heard);
    state.broken = true;

    await expect(tracked.store.write('one', { game: 'g' })).rejects.toThrow('No room');
    await tracked.settled();

    expect(tracked.failing()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);

    state.broken = false;
    await tracked.store.write('one', { game: 'g' });
    await tracked.settled();

    expect(tracked.failing()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('have all ended, well or badly, when the store says it is settled', async () => {
    let fail = () => {};
    const tracked = trackWrites({
      read: memoryStore().read,
      write: () => new Promise((_resolve, reject) => (fail = () => reject(new Error('late')))),
    });
    const written = tracked.store.write('one', { game: 'g' }).catch(() => undefined);
    let settled = false;
    const waited = tracked.settled().then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(settled).toBe(false);

    fail();
    await Promise.all([written, waited]);

    expect(settled).toBe(true);
  });
});
