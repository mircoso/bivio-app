/**
 * The book is read again each time the reader comes back to its page, and the game can be played
 * before the answer arrives: an answer that comes late replaces nothing.
 */
import type { GameState } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { memoryStore, type SaveStore } from '../saves/store';
import { sampleBook } from '../testing/book';
import { GameController, type SlotView } from './controller';

const book = sampleBook();

/**
 * A store whose next read can be held back. It reads what is there when asked, as a database does,
 * and answers only when released.
 */
function slowStore() {
  const store = memoryStore();
  let next: { asked: () => void; answer: Promise<void> } | null = null;
  const slow: SaveStore = {
    write: store.write,
    read: async (storyId) => {
      const held = next;
      next = null;
      const saved = await store.read(storyId);
      held?.asked();
      await held?.answer;
      return saved;
    },
  };
  const holdNextRead = () => {
    let release = () => {};
    let fail: (error: Error) => void = () => {};
    const answer = new Promise<void>((resolve, reject) => {
      release = resolve;
      fail = reject;
    });
    const asked = new Promise<void>((resolve) => {
      next = { asked: resolve, answer };
    });
    return { asked, release, fail };
  };
  return { store: slow, holdNextRead };
}

let seed = 0;

async function open(store: SaveStore) {
  const controller = new GameController(book, store, () => (seed += 1));
  await controller.open();
  return controller;
}

const state = (controller: GameController) => controller.snapshot().state as GameState;

async function play(controller: GameController, choice: string) {
  controller.act(state(controller), { type: 'choose', choice });
  await controller.settled();
}

async function begin(controller: GameController) {
  controller.start();
  controller.act(state(controller), { type: 'answer', value: 'Ada' });
  await controller.settled();
}

/** A game under way, and the answer of a second reading of it held back. */
async function reopening() {
  const { store, holdNextRead } = slowStore();
  const controller = await open(store);
  await begin(controller);
  const held = holdNextRead();
  const late = controller.open();
  await held.asked;
  return { store, controller, late, ...held };
}

describe('a late answer of an earlier reading', () => {
  it('does not replace a game started meanwhile, which goes on being saved', async () => {
    const { store, controller, late, release } = await reopening();
    controller.start();
    const started = state(controller);

    release();
    await late;

    expect(state(controller)).toBe(started);
    await controller.settled();
    controller.act(started, { type: 'answer', value: 'Bea' });
    await controller.settled();
    expect(controller.snapshot()).toMatchObject({ outdated: false, notSaved: false });
    expect((await open(store)).snapshot().state?.seed).toBe(started.seed);
  });

  it('does not take back a step of the game continued meanwhile', async () => {
    const { controller, late, release } = await reopening();
    await controller.open();
    await play(controller, 'take');
    const taken = state(controller);

    release();
    await late;

    expect(state(controller)).toBe(taken);
    expect(controller.snapshot().step?.after).toBe(taken);
  });

  it('gives way to a later reading, also with nothing played since', async () => {
    const { store, controller, late, release } = await reopening();
    const elsewhere = await open(store);
    await play(elsewhere, 'take');
    await controller.open();

    release();
    await late;

    expect(state(controller).inventory).toEqual(state(elsewhere).inventory);
  });

  it('does not undo a save loaded meanwhile', async () => {
    const { store, holdNextRead } = slowStore();
    const controller = await open(store);
    await begin(controller);
    await controller.saveSlot('Hall');
    await play(controller, 'take');
    const held = holdNextRead();
    const late = controller.open();
    await held.asked;

    const [hall] = controller.snapshot().slots;
    expect(await controller.loadSlot(hall as SlotView)).toBe('done');
    const loaded = state(controller);
    held.release();
    await late;

    expect(state(controller)).toBe(loaded);
  });

  it('does not bring back what was forgotten meanwhile', async () => {
    const { controller, late, release } = await reopening();
    await controller.restartFromNothing();
    const fresh = state(controller);

    release();
    await late;

    expect(state(controller)).toBe(fresh);
  });

  it('that fails changes nothing: a later one has read the game', async () => {
    const { store, controller, late, fail } = await reopening();
    await controller.open();

    fail(new Error('closed'));
    await late;
    await play(controller, 'take');

    expect(controller.snapshot()).toMatchObject({ notSaved: false, blocked: false });
    expect((await open(store)).snapshot().state?.inventory).toEqual(state(controller).inventory);
  });
});
