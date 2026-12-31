import { emptyMemory, serializeMemory, serializeSave, type GameState } from '@bivio/engine';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { openIndexedDbStore } from '../saves/indexeddb';
import { memoryStore, type SaveStore } from '../saves/store';
import { italian, modules, sampleBook, story } from '../testing/book';
import { GameController } from './controller';

const book = sampleBook();

async function open(store: SaveStore, played = book) {
  const controller = new GameController(played, store, () => 7);
  await controller.open();
  return controller;
}

const state = (controller: GameController) => controller.snapshot().state as GameState;
const choose = (controller: GameController, ...choices: string[]) => {
  for (const choice of choices) {
    controller.act(state(controller), { type: 'choose', choice });
  }
};

async function begun(store: SaveStore) {
  const controller = await open(store);
  controller.start();
  controller.act(state(controller), { type: 'answer', value: 'Ada' });
  await controller.settled();
  return controller;
}

describe('a game', () => {
  it('starts only when asked, with the seed it is given', async () => {
    const controller = await open(memoryStore());
    expect(controller.snapshot()).toMatchObject({ state: null, problem: null });

    controller.start();

    expect(state(controller)).toMatchObject({ seed: 7, sectionId: 'start' });
  });

  it('is saved after every action and resumed where it was, with the same state', async () => {
    const store = memoryStore();
    const controller = await begun(store);
    expect((await open(store)).snapshot().state).toEqual(state(controller));

    choose(controller, 'take');
    await controller.settled();

    const resumed = (await open(store)).snapshot().state;
    expect(resumed).toEqual(state(controller));
    expect(resumed?.inventory).toEqual({ lamp: 1, coin: 3 });
  });

  it('is kept apart from the games of other books', async () => {
    const store = memoryStore();
    await begun(store);
    const found = modules('second', { ...story, id: 'second' }, { it: italian });
    const [second] = loadCatalogue(found.stories, found.locales).books;

    expect((await open(store, second)).snapshot().state).toBeNull();
  });

  it('is already on its way to the store when the book is opened again', async () => {
    const store = memoryStore();
    const controller = await begun(store);

    choose(controller, 'take');
    choose(controller, 'wait');

    expect((await open(store)).snapshot().state).toEqual(state(controller));
  });

  it('ignores an action meant for an earlier page, such as a second click', async () => {
    const controller = await begun(memoryStore());
    const before = state(controller);
    choose(controller, 'wait');
    const after = state(controller);

    controller.act(before, { type: 'choose', choice: 'wait' });

    expect(state(controller)).toBe(after);
  });

  it('says when an answer cannot be taken, and waits for another', async () => {
    const controller = await open(memoryStore());
    controller.start();

    controller.act(state(controller), { type: 'answer', value: '   ' });

    expect(controller.snapshot().refused).toBe('invalid-answer');
    expect(state(controller).sectionId).toBe('start');

    controller.act(state(controller), { type: 'answer', value: 'Ada' });
    expect(controller.snapshot().refused).toBeNull();
  });

  it('keeps the step just taken, to tell the reader what changed', async () => {
    const controller = await begun(memoryStore());
    const before = state(controller);

    choose(controller, 'take');

    expect(controller.snapshot().step).toEqual({ before, after: state(controller) });
    expect((await open(memoryStore())).snapshot().step).toBeNull();
  });
});

describe('what earlier games found', () => {
  const stored = async (store: SaveStore) =>
    JSON.parse((await store.read('sample')).memory as string).memory;

  it('counts the ending reached since a game was saved as the latest, when it is resumed', async () => {
    const store = memoryStore();
    const game = state(await begun(store));
    const carried = { ...game.memory, endings: ['lost', 'home'] };
    await store.write('sample', {
      game: serializeSave({ ...game, memory: carried }),
      memory: serializeMemory({ ...emptyMemory('sample'), endings: ['home', 'lost'] }),
    });

    const resumed = await open(store);

    expect(state(resumed).memory.endings).toEqual(['home', 'lost']);
  });

  it('is updated after each action and passed to the next game', async () => {
    const store = memoryStore();
    const controller = await begun(store);
    choose(controller, 'leave');
    controller.start();
    controller.act(state(controller), { type: 'answer', value: 'Ada' });
    choose(controller, 'drop');
    await controller.settled();

    expect(await stored(store)).toMatchObject({ endings: ['home', 'lost'], secrets: ['well'] });
    expect(state(controller).memory.endings).toEqual(['home', 'lost']);
  });

  it('is not updated by only opening a finished game again', async () => {
    const store = memoryStore();
    const controller = await begun(store);
    choose(controller, 'leave');
    await controller.settled();
    const later = { ...emptyMemory('sample'), endings: ['home', 'lost'] };
    await store.write('sample', { memory: serializeMemory(later) });

    await (await open(store)).settled();

    expect((await stored(store)).endings).toEqual(['home', 'lost']);
  });

  it('reaches a game resumed after it was saved', async () => {
    const store = memoryStore();
    await begun(store);
    const elsewhere = { ...emptyMemory('sample'), secrets: ['well'] };
    await store.write('sample', { memory: serializeMemory(elsewhere) });

    const resumed = await open(store);

    expect(state(resumed).memory.secrets).toEqual(['well']);
    expect(resumed.snapshot().memory.secrets).toEqual(['well']);
  });
});

describe('a save that cannot be used', () => {
  async function savedGame(): Promise<GameState> {
    return state(await begun(memoryStore()));
  }

  it.each([
    ['not JSON', async () => '{', 'invalid-save'],
    ['of a newer version', async () => '{"saveVersion": 9}', 'newer-save-version'],
    [
      'of another book',
      async () => serializeSave({ ...(await savedGame()), storyId: 'other' }),
      'other-story',
    ],
    [
      'out of step with the book',
      async () => serializeSave({ ...(await savedGame()), sectionId: 'gone' }),
      'incompatible-save',
    ],
  ])('is reported when it is %s, and left alone until a new game', async (_label, text, code) => {
    const store = memoryStore();
    const saved = await text();
    await store.write('sample', { game: saved });

    const controller = await open(store);
    await controller.settled();

    expect(controller.snapshot()).toMatchObject({ state: null, problem: { kind: 'game', code } });
    expect((await store.read('sample')).game).toBe(saved);

    controller.start();
    await controller.settled();
    expect(controller.snapshot().problem).toBeNull();
    expect((await store.read('sample')).game).not.toBe(saved);
  });

  it('includes the memory: no game is played until the reader agrees to forget it', async () => {
    const store = memoryStore();
    await store.write('sample', { memory: '{"memoryVersion": 9}' });

    const controller = await open(store);
    controller.start();
    await controller.settled();

    expect(controller.snapshot()).toMatchObject({
      state: null,
      problem: { kind: 'memory', code: 'newer-save-version' },
    });
    expect((await store.read('sample')).memory).toBe('{"memoryVersion": 9}');

    await controller.forgetMemory();
    controller.start();

    expect(controller.snapshot().problem).toBeNull();
    expect(state(controller).sectionId).toBe('start');
  });
});

describe('giving up a damaged memory', () => {
  it('leaves the game in progress', async () => {
    const store = memoryStore();
    const played = state(await begun(store));
    await store.write('sample', { memory: '{' });
    const controller = await open(store);

    await controller.forgetMemory();

    expect(controller.snapshot()).toMatchObject({ problem: null, state: { sectionId: 'hall' } });
    expect(state(controller).rng).toBe(played.rng);
  });
});

describe('a saved value that is not a text', () => {
  /** Puts a value straight into the database, past the store. */
  async function plant(factory: IDBFactory, name: 'game' | 'memory', value: unknown) {
    await openIndexedDbStore(factory);
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = factory.open('bivio');
      request.onsuccess = () => resolve(request.result);
    });
    await new Promise<void>((resolve) => {
      const transaction = database.transaction(name, 'readwrite');
      transaction.objectStore(name).put(value, 'sample');
      transaction.oncomplete = () => resolve();
    });
    database.close();
  }

  it.each([
    ['game', 42],
    ['game', { saveVersion: 1 }],
    ['memory', ['home']],
  ] as const)('is reported, not taken for nothing (%s: %j)', async (name, value) => {
    const factory = new IDBFactory();
    await plant(factory, name, value);

    const controller = await open(await openIndexedDbStore(factory));

    expect(controller.snapshot()).toMatchObject({
      state: null,
      problem: { kind: name, code: 'invalid-save' },
    });
  });
});

describe('a device that cannot keep games', () => {
  const broken = (failing: 'read' | 'write'): SaveStore => {
    const store = memoryStore();
    return { ...store, [failing]: () => Promise.reject(new Error('quota')) };
  };

  it('says so when a game cannot be written, and plays on', async () => {
    const controller = await begun(broken('write'));

    expect(controller.snapshot().notSaved).toBe(true);
    expect(state(controller).sectionId).toBe('hall');
  });

  it('starts from nothing in the page, where nothing can be read or kept', async () => {
    const store = broken('read');
    let writes = 0;
    store.write = async () => {
      writes += 1;
    };
    const controller = await begun(store);
    choose(controller, 'leave');

    expect(await controller.restartFromNothing()).toBe('done');

    expect(state(controller)).toMatchObject({ sectionId: 'start', run: 2 });
    expect(controller.snapshot().memory).toMatchObject({ endings: [], visited: ['start'] });
    expect(controller.snapshot().step).toBeNull();
    expect(writes).toBe(0);
  });

  it('forgets in the page, where nothing can be read or kept', async () => {
    const store = broken('read');
    let writes = 0;
    store.write = async () => {
      writes += 1;
    };
    const controller = await begun(store);
    choose(controller, 'leave');

    expect(await controller.forgetDiscoveries()).toBe('done');

    expect(controller.snapshot().memory).toMatchObject({ endings: [] });
    expect(state(controller).memory).toEqual(controller.snapshot().memory);
    expect(writes).toBe(0);
  });

  it('writes nothing over what it could not read', async () => {
    const store = broken('read');
    let writes = 0;
    store.write = async () => {
      writes += 1;
    };

    const controller = await begun(store);

    expect(controller.snapshot().notSaved).toBe(true);
    expect(state(controller).sectionId).toBe('hall');
    expect(writes).toBe(0);
  });
});

describe('starting from nothing', () => {
  /** A game in the hall, after one that found an ending and a secret, with a save made. */
  async function played(store: SaveStore) {
    const controller = await begun(store);
    choose(controller, 'leave');
    controller.start();
    controller.act(state(controller), { type: 'answer', value: 'Ada' });
    choose(controller, 'drop');
    controller.start();
    controller.act(state(controller), { type: 'answer', value: 'Ada' });
    await controller.saveSlot('prima');
    return controller;
  }
  const emptied = {
    endings: [],
    secrets: [],
    visited: ['start'],
    passages: [],
    runs: 3,
    era: 1,
  };

  it('begins a new game with nothing remembered, and keeps the saves', async () => {
    const store = memoryStore();
    const controller = await played(store);
    const { slots } = await store.read('sample');

    expect(await controller.restartFromNothing()).toBe('done');

    expect(state(controller)).toMatchObject({ sectionId: 'start', inventory: {}, run: 4 });
    expect(controller.snapshot()).toMatchObject({ step: null, busy: false, notSaved: false });
    expect(controller.snapshot().memory).toMatchObject({ ...emptied, runs: 4 });
    expect((await store.read('sample')).slots).toEqual(slots);
    const reopened = await open(store);
    expect(state(reopened)).toEqual(state(controller));
    expect(reopened.snapshot().memory).toEqual(controller.snapshot().memory);
  });

  it('writes the new game and the emptied memory at once, before showing them', async () => {
    const store = memoryStore();
    const controller = await played(store);
    const before = state(controller);
    const writes: unknown[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = store.write;
    store.write = async (id, changes) => {
      await held;
      await write(id, (stored) => {
        const made = typeof changes === 'function' ? changes(stored) : changes;
        writes.push(Object.keys(made).sort());
        return made;
      });
    };

    const restarted = controller.restartFromNothing();
    await Promise.resolve();
    expect(state(controller)).toBe(before);
    expect(controller.snapshot().busy).toBe(true);
    release();
    await restarted;

    expect(writes).toEqual([['game', 'memory', 'savedAt']]);
    expect(state(controller).sectionId).toBe('start');
  });

  it('changes nothing when it cannot be written, and says so', async () => {
    const store = memoryStore();
    const controller = await played(store);
    const before = controller.snapshot();
    const stored = await store.read('sample');
    store.write = () => Promise.reject(new Error('quota'));

    expect(await controller.restartFromNothing()).toBe('failed');

    expect(state(controller)).toBe(before.state);
    expect(controller.snapshot().memory).toEqual(before.memory);
    expect(await store.read('sample')).toEqual(stored);
  });

  it('begins one game when asked twice, and takes no other restart meanwhile', async () => {
    let seeds = 0;
    const store = memoryStore();
    const controller = new GameController(book, store, () => (seeds += 1));
    await controller.open();
    controller.start();
    controller.act(state(controller), { type: 'answer', value: 'Ada' });

    const first = controller.restartFromNothing();
    const second = controller.restartFromNothing();
    controller.start();

    expect(await second).toBe('failed');
    expect(await first).toBe('done');
    expect(seeds).toBe(2);
    expect(state(controller).seed).toBe(2);
  });

  it('leaves the game another window has moved on', async () => {
    const store = memoryStore();
    const controller = await played(store);
    const other = await open(store);
    choose(other, 'wait');
    await other.settled();
    const stored = await store.read('sample');

    expect(await controller.restartFromNothing()).toBe('outdated');

    expect(await store.read('sample')).toEqual(stored);
  });

  it('replaces a game that cannot be read', async () => {
    const store = memoryStore();
    await store.write('sample', {
      game: '{',
      memory: serializeMemory({ ...emptyMemory('sample'), secrets: ['well'] }),
    });
    const controller = await open(store);

    expect(await controller.restartFromNothing()).toBe('done');

    expect(controller.snapshot()).toMatchObject({ problem: null, memory: { secrets: [] } });
    expect((await open(store)).snapshot().state).toEqual(state(controller));
  });
});
