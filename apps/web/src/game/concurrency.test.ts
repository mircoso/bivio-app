/**
 * The same book open in two places at once: two tabs, or the installed app and a tab. What earlier
 * games found is never lost, and a game in progress is never replaced without saying so.
 */
import type { GameState } from '@bivio/engine';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { openIndexedDbStore } from '../saves/indexeddb';
import { memoryStore, type SaveStore } from '../saves/store';
import { sampleBook } from '../testing/book';
import { GameController } from './controller';

const book = sampleBook();

async function open(store: SaveStore, seed = 7) {
  const controller = new GameController(book, store, () => seed);
  await controller.open();
  return controller;
}

const state = (controller: GameController) => controller.snapshot().state as GameState;

function choose(controller: GameController, ...choices: string[]) {
  for (const choice of choices) {
    controller.act(state(controller), { type: 'choose', choice });
  }
}

function begin(controller: GameController) {
  controller.start();
  controller.act(state(controller), { type: 'answer', value: 'Ada' });
}

/** The same game; its memory also holds where the other window has been. */
const sameGame = (game: GameState) => ({
  ...game,
  memory: expect.objectContaining({ endings: game.memory.endings, secrets: game.memory.secrets }),
});

async function storedMemory(store: SaveStore) {
  const { memory } = await store.read('sample');
  return JSON.parse(memory as string).memory;
}

const kinds: [string, () => () => Promise<SaveStore>][] = [
  [
    'in memory',
    () => {
      const store = memoryStore();
      return async () => store;
    },
  ],
  [
    'in IndexedDB',
    () => {
      const factory = new IDBFactory();
      return () => openIndexedDbStore(factory);
    },
  ],
];

describe.each(kinds)('two windows on one book, saved %s', (_label, device) => {
  /** The first starts a game; the second opens it. */
  async function twoWindows() {
    const connect = device();
    const first = await open(await connect());
    begin(first);
    await first.settled();
    const second = await open(await connect());
    return { connect, first, second };
  }

  it('keeps the endings and secrets found in either of them', async () => {
    const { connect, first, second } = await twoWindows();
    choose(second, 'leave');
    await second.settled();

    choose(first, 'drop');
    await first.settled();

    expect(await storedMemory(await connect())).toMatchObject({
      endings: ['home', 'lost'],
      secrets: ['well'],
      visited: expect.arrayContaining(['home', 'lost']),
    });
    expect(first.snapshot().memory.endings).toEqual(['home', 'lost']);
  });

  it('keeps what one found when the other only takes a step', async () => {
    const { connect, first, second } = await twoWindows();
    choose(second, 'leave');
    await second.settled();

    choose(first, 'wait');
    await first.settled();

    expect(await storedMemory(await connect())).toMatchObject({ endings: ['home'] });
  });

  it('never replaces the game of the other, and says that it did not save', async () => {
    const { connect, first, second } = await twoWindows();
    choose(second, 'take');
    await second.settled();

    choose(first, 'wait');
    await first.settled();

    expect(first.snapshot().outdated).toBe(true);
    expect(second.snapshot().outdated).toBe(false);
    expect((await open(await connect())).snapshot().state).toEqual(sameGame(state(second)));
  });

  it('takes no more actions until the saved game is loaded again', async () => {
    const { first, second } = await twoWindows();
    choose(second, 'take');
    await second.settled();
    choose(first, 'wait');
    await first.settled();
    const stale = state(first);

    choose(first, 'wait');
    first.start();
    expect(state(first)).toBe(stale);

    await first.open();
    expect(first.snapshot()).toMatchObject({ outdated: false, step: null });
    expect(state(first)).toEqual(sameGame(state(second)));
    choose(first, 'wait');
    await first.settled();
    expect(first.snapshot().outdated).toBe(false);
  });

  it('keeps the first of two new games started at once', async () => {
    const connect = device();
    const first = await open(await connect(), 1);
    const second = await open(await connect(), 2);

    first.start();
    second.start();
    await Promise.all([first.settled(), second.settled()]);

    expect(second.snapshot().outdated).toBe(true);
    expect((await open(await connect())).snapshot().state?.seed).toBe(1);
  });

  it('does not take its own quick actions for those of another', async () => {
    const connect = device();
    const only = await open(await connect());

    begin(only);
    choose(only, 'take', 'wait', 'hum');
    await only.settled();

    expect(only.snapshot()).toMatchObject({ outdated: false, notSaved: false });
    expect((await open(await connect())).snapshot().state).toEqual(state(only));
  });

  it('does not overwrite a memory the other has made unreadable to this one', async () => {
    const { connect, first } = await twoWindows();
    const newer = '{"memoryVersion": 9}';
    await (await connect()).write('sample', { memory: newer });

    choose(first, 'wait');
    await first.settled();

    expect(first.snapshot().outdated).toBe(true);
    expect((await (await connect()).read('sample')).memory).toBe(newer);
  });

  it('forgets a damaged memory, but not one the other has written since', async () => {
    const connect = device();
    await (await connect()).write('sample', { memory: '{' });
    const first = await open(await connect());
    const second = await open(await connect());
    await first.forgetMemory();
    begin(first);
    choose(first, 'leave');
    await first.settled();

    await second.forgetMemory();

    expect(await storedMemory(await connect())).toMatchObject({ endings: ['home'] });
    expect(second.snapshot()).toMatchObject({ problem: null, memory: { endings: ['home'] } });
  });

  it('gives a new game the endings reached in the other window', async () => {
    const { first, second } = await twoWindows();
    choose(second, 'leave');
    await second.settled();
    choose(first, 'wait');
    await first.settled();

    await first.open();
    first.start();

    expect(state(first).memory.endings).toEqual(['home']);
  });
});

describe('a write that fails', () => {
  it('does not make the next one look like the work of another window', async () => {
    const store = memoryStore();
    let failing = false;
    const flaky: SaveStore = {
      read: store.read,
      write: (...args) => (failing ? Promise.reject(new Error('quota')) : store.write(...args)),
    };
    const controller = await open(flaky);
    begin(controller);
    await controller.settled();

    failing = true;
    choose(controller, 'take');
    await controller.settled();
    expect(controller.snapshot().notSaved).toBe(true);
    failing = false;
    choose(controller, 'wait');
    await controller.settled();

    expect(controller.snapshot()).toMatchObject({ outdated: false, notSaved: false });
    expect((await open(store)).snapshot().state).toEqual(state(controller));
  });
});
