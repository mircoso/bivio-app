/**
 * The saves the reader makes, and forgetting what was found: nothing is replaced that the reader
 * has not seen, in this window or in another.
 */
import type { GameState } from '@bivio/engine';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { openIndexedDbStore } from '../saves/indexeddb';
import { MAX_SLOT_NAME } from '../saves/slots';
import { memoryStore, type SaveStore } from '../saves/store';
import { sampleBook } from '../testing/book';
import { GameController, type SlotResult, type SlotView } from './controller';

const book = sampleBook();

let clock = 0;
const now = () => new Date(Date.UTC(2026, 0, 1, 12, 0, (clock += 1)));

async function open(store: SaveStore, seed = 7) {
  const controller = new GameController(book, store, () => seed, now);
  await controller.open();
  return controller;
}

const state = (controller: GameController) => controller.snapshot().state as GameState;
const slots = (controller: GameController) => controller.snapshot().slots;
const slot = (controller: GameController, name: string) => {
  const found = slots(controller).find((one) => one.name === name);
  if (!found) {
    throw new Error(`No save called ${name}`);
  }
  return found;
};

async function choose(controller: GameController, ...choices: string[]) {
  for (const choice of choices) {
    controller.act(state(controller), { type: 'choose', choice });
  }
  await controller.settled();
}

async function begin(controller: GameController, name = 'Ada') {
  controller.start();
  controller.act(state(controller), { type: 'answer', value: name });
  await controller.settled();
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

describe.each(kinds)('the saves of a book, kept %s', (_label, device) => {
  async function inTheHall() {
    const connect = device();
    const controller = await open(await connect());
    await begin(controller);
    return { connect, controller };
  }

  it('keeps a save under a name, with its time, and finds it again', async () => {
    const { connect, controller } = await inTheHall();

    expect(await controller.saveSlot('  Before   the dog ')).toBe('done');

    const again = await open(await connect());
    expect(slots(again)).toHaveLength(1);
    expect(slot(again, 'Before the dog')).toMatchObject({
      problem: null,
      state: { sectionId: 'hall', run: 1 },
      savedAt: expect.stringMatching(/^2026-01-01T12:/),
    });
    // The time of the game in progress is kept with it.
    expect(again.snapshot().savedAt).toMatch(/^2026-01-01T12:/);
  });

  it('asks for a name that can be read', async () => {
    const { controller } = await inTheHall();

    expect(await controller.saveSlot('   ')).toBe('invalid');
    expect(await controller.saveSlot('x'.repeat(MAX_SLOT_NAME + 1))).toBe('invalid');
    expect(slots(controller)).toEqual([]);
  });

  it('replaces a save of the same name only when told which', async () => {
    const { controller } = await inTheHall();
    await controller.saveSlot('One');
    const first = slot(controller, 'One');
    await choose(controller, 'take');

    expect(await controller.saveSlot('one')).toBe('exists');
    expect(slot(controller, 'One')).toEqual(first);

    expect(await controller.saveSlot('One', first)).toBe('done');
    expect(slots(controller)).toHaveLength(1);
    expect(slot(controller, 'One').state?.inventory).toEqual({ lamp: 1, coin: 3 });
  });

  it('loads a save, which becomes the game in progress', async () => {
    const { connect, controller } = await inTheHall();
    await controller.saveSlot('Hall');
    const saved = state(controller);
    await choose(controller, 'drop');

    expect(await controller.loadSlot(slot(controller, 'Hall'))).toBe('done');

    expect(state(controller)).toMatchObject({
      sectionId: 'hall',
      status: 'playing',
      visited: saved.visited,
    });
    // What the game since found is not lost with it.
    expect(state(controller).memory).toMatchObject({ endings: ['lost'], secrets: ['well'] });
    expect(controller.snapshot().step).toBeNull();
    expect(state(await open(await connect()))).toEqual(state(controller));
    await choose(controller, 'told');
    expect(state(controller).status).toBe('ended');
  });

  it('takes no action while a save is being loaded', async () => {
    const { controller } = await inTheHall();
    await controller.saveSlot('Hall');
    await choose(controller, 'take');
    const before = state(controller);

    const loading = controller.loadSlot(slot(controller, 'Hall'));
    controller.act(before, { type: 'choose', choice: 'wait' });
    controller.start();
    await loading;
    await controller.settled();

    expect(state(controller).inventory).toEqual({});
  });

  it('renames a save, but not to the name of another', async () => {
    const { controller } = await inTheHall();
    await controller.saveSlot('One');
    await controller.saveSlot('Two');

    expect(await controller.renameSlot(slot(controller, 'One'), 'two')).toBe('exists');
    expect(await controller.renameSlot(slot(controller, 'One'), 'First')).toBe('done');
    expect(
      slots(controller)
        .map((one) => one.name)
        .sort(),
    ).toEqual(['First', 'Two']);
  });

  it('deletes a save', async () => {
    const { connect, controller } = await inTheHall();
    await controller.saveSlot('One');

    expect(await controller.deleteSlot(slot(controller, 'One'))).toBe('done');

    expect(slots(await open(await connect()))).toEqual([]);
  });

  it.each([
    ['text that is not a save', 'nonsense', 'damaged', null],
    ['of a newer version', '{"slotVersion": 9, "name": "New"}', 'newer-save-version', null],
    [
      'with a game that cannot be read',
      '{"slotVersion":1,"name":"Torn","savedAt":"2026-01-01T00:00:00.000Z","save":"{"}',
      'invalid-save',
      'Torn',
    ],
  ])('lists a save that is %s, which can only be deleted', async (_label, text, problem, name) => {
    const { connect } = await inTheHall();
    await (await connect()).write('sample', { slots: { odd: text } });

    const controller = await open(await connect());

    expect(slots(controller)).toEqual([
      expect.objectContaining({ id: 'odd', problem, name, state: null }),
    ]);
    const odd = slots(controller)[0] as SlotView;
    expect(await controller.loadSlot(odd)).toBe('failed');
    expect(state(controller).sectionId).toBe('hall');
    expect(await controller.deleteSlot(odd)).toBe('done');
    expect(slots(controller)).toEqual([]);
  });

  describe('with the book open in another window', () => {
    async function twoWindows() {
      const { connect, controller: first } = await inTheHall();
      await first.saveSlot('Hall');
      const second = await open(await connect());
      return { connect, first, second };
    }

    it('does not load over a game the other has moved on', async () => {
      const { connect, first, second } = await twoWindows();
      await choose(second, 'take');

      expect(await first.loadSlot(slot(first, 'Hall'))).toBe('outdated');

      expect(first.snapshot().outdated).toBe(true);
      expect(state(await open(await connect())).inventory).toEqual({ lamp: 1, coin: 3 });
    });

    it('does not save the page it shows once the other has moved on', async () => {
      const { first, second } = await twoWindows();
      await choose(second, 'take');

      expect(await first.saveSlot('Stale')).toBe('outdated');
      expect(first.snapshot().outdated).toBe(true);
      await second.refreshSlots();
      expect(slots(second).map((one) => one.name)).toEqual(['Hall']);
    });

    it('tells the other that loading a save has moved its game', async () => {
      const { first, second } = await twoWindows();
      await choose(first, 'take');
      await second.open();

      expect(await second.loadSlot(slot(second, 'Hall'))).toBe('done');
      await choose(first, 'wait');

      expect(first.snapshot().outdated).toBe(true);
    });

    it.each(['load', 'rename', 'delete', 'replace'])(
      'does not %s a save the other has changed since it was listed',
      async (what) => {
        const { first, second } = await twoWindows();
        const listed = slot(first, 'Hall');
        await second.saveSlot('Hall', slot(second, 'Hall'));

        const acts: Record<string, () => Promise<SlotResult>> = {
          load: () => first.loadSlot(listed),
          rename: () => first.renameSlot(listed, 'Mine'),
          delete: () => first.deleteSlot(listed),
          replace: () => first.saveSlot('Hall', listed),
        };

        const result = await acts[what]?.();

        expect(result).toBe(what === 'replace' ? 'exists' : 'changed');
        // The list shows what is there now.
        expect(slot(first, 'Hall').text).not.toBe(listed.text);
      },
    );
  });

  describe('and forgetting what was found', () => {
    it('forgets endings and secrets, and keeps the road of the game in progress', async () => {
      const { connect, controller } = await inTheHall();
      await choose(controller, 'drop');
      await begin(controller);
      await controller.saveSlot('Knowing');
      expect(controller.snapshot().memory).toMatchObject({ endings: ['lost'], secrets: ['well'] });

      expect(await controller.forgetDiscoveries()).toBe('done');

      expect(controller.snapshot().memory).toMatchObject({
        endings: [],
        secrets: [],
        visited: ['start', 'hall'],
      });
      expect(state(controller).memory.secrets).toEqual([]);
      const again = await open(await connect());
      expect(again.snapshot().memory.endings).toEqual([]);
      // A save made before does not bring back what was forgotten.
      expect(await again.loadSlot(slot(again, 'Knowing'))).toBe('done');
      expect(state(again)).toMatchObject({ run: 2, memory: { endings: [], secrets: [] } });
    });

    it('does not do so over a game another window has moved on', async () => {
      const { connect, controller: first } = await inTheHall();
      const second = await open(await connect());
      await choose(second, 'drop');

      expect(await first.forgetDiscoveries()).toBe('outdated');

      expect((await open(await connect())).snapshot().memory.secrets).toEqual(['well']);
    });
  });
});

describe('where nothing can be kept', () => {
  it('has no saves, says so, and refuses to make one', async () => {
    const broken: SaveStore = {
      read: () => Promise.reject(new Error('blocked')),
      write: () => Promise.reject(new Error('blocked')),
    };
    const controller = await open(broken);
    controller.start();

    expect(controller.snapshot()).toMatchObject({ blocked: true, slots: [], savedAt: null });
    expect(await controller.saveSlot('One')).toBe('failed');
  });

  it('says that a game could not be saved, and keeps no time for it', async () => {
    const store = memoryStore();
    let failing = false;
    const controller = await open({
      read: store.read,
      write: (...args) => (failing ? Promise.reject(new Error('quota')) : store.write(...args)),
    });
    await begin(controller);
    const savedAt = controller.snapshot().savedAt;

    failing = true;
    await choose(controller, 'take');

    expect(controller.snapshot()).toMatchObject({ notSaved: true, blocked: false, savedAt });
    expect(await controller.saveSlot('One')).toBe('failed');
  });
});
