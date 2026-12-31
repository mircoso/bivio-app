/** What the reader is told about new versions of the app and about installing it. */
import { emptyMemory, serializeMemory } from '@bivio/engine';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from '../i18n';
import { createInstall, type Install, type InstallEnvironment } from '../pwa/install';
import { createUpdates, type Updates, type UpdateState } from '../pwa/updates';
import { memoryStore, type SaveStore } from '../saves/store';
import { catalogueOf, sampleBook, story } from '../testing/book';
import { App } from './App';
import { NewVersionNotice } from './Updates';

const catalogue = catalogueOf(sampleBook());

/** Updates that are in the state a test wants. */
function updatesIn(initial: UpdateState = 'current') {
  let state = initial;
  const listeners = new Set<() => void>();
  const updates = {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    snapshot: () => state,
    register: async () => undefined,
    check: async () => undefined,
    apply: vi.fn<Updates['apply']>(async () => undefined),
    replaced: () => {
      state = 'replaced';
      listeners.forEach((listener) => listener());
    },
  };
  const become = (next: UpdateState) =>
    act(() => {
      state = next;
      listeners.forEach((listener) => listener());
    });
  return { updates, become };
}

interface Options {
  updates?: Updates;
  install?: Install;
  store?: SaveStore;
  openStore?: () => Promise<SaveStore>;
  language?: string;
}

function app({
  updates,
  install,
  store = memoryStore(),
  openStore,
  language = 'it',
}: Options = {}) {
  const user = userEvent.setup();
  render(
    <App
      catalogue={catalogue}
      openStore={openStore ?? (async () => store)}
      newSeed={() => 1}
      preferredLanguages={[language]}
      {...(updates && { updates })}
      {...(install && { install })}
    />,
  );
  return { user, store };
}

const findButton = (name: string) => screen.findByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });

async function startReading(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await findButton('Comincia a leggere'));
  await screen.findByRole('article');
}

describe('a new version of the app', () => {
  it('is proposed, and nothing changes until the reader says so', async () => {
    window.location.hash = '#/book/sample';
    const { updates, become } = updatesIn();
    const { user } = app({ updates });
    await startReading(user);
    expect(screen.queryByText(/nuova versione/)).toBeNull();

    await become('available');

    expect(screen.getByText(/nuova versione/)).toBeTruthy();
    expect(screen.getByRole('article')).toBeTruthy();
    expect(updates.apply).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Più tardi' }));
    expect(screen.queryByText(/nuova versione/)).toBeNull();
    expect(screen.getByRole('article')).toBeTruthy();
  });

  it('is brought in only after what is being written has been', async () => {
    window.location.hash = '#/book/sample';
    const { updates, become } = updatesIn();
    const inner = memoryStore();
    let finish = () => {};
    const slow: SaveStore = {
      read: inner.read,
      write: (id, changes) =>
        new Promise<void>((resolve) => (finish = resolve)).then(() => inner.write(id, changes)),
    };
    const { user } = app({ updates, store: slow });
    await startReading(user);
    await become('available');

    await user.click(screen.getByRole('button', { name: 'Ricarica' }));
    const settled = updates.apply.mock.calls[0]?.[0] as () => Promise<void>;
    let done = false;
    const waited = settled().then(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve));

    expect(done).toBe(false);
    finish();
    await waited;
    expect((await inner.read('sample')).game).not.toBeNull();
  });

  it('held back by other windows says to close them, and can be asked for again', async () => {
    const { updates, become } = updatesIn('available');
    const { user } = app({ updates });
    await findButton('Ricarica');

    become('held');

    expect(screen.getByText(/altre finestre/)).toBeDefined();
    expect(screen.queryByText(/C’è una nuova versione/)).toBeNull();
    await user.click(await findButton('Ricarica'));
    expect(updates.apply).toHaveBeenCalled();
  });

  it('held back is told also to who had put the notice off', async () => {
    const { updates, become } = updatesIn('available');
    const { user } = app({ updates });
    const notice = () => screen.queryByText(/altre finestre/);
    await user.click(await findButton('Più tardi'));
    expect(queryButton('Più tardi')).toBeNull();

    become('held');
    expect(notice()).not.toBeNull();
    await user.click(await findButton('Più tardi'));

    expect(notice()).toBeNull();
  });

  it('held back is told again each time it is asked for, from wherever that is', async () => {
    const i18n = createI18n('it');
    const user = userEvent.setup();
    const notice = (asked: number) => (
      <I18nextProvider i18n={i18n}>
        <NewVersionNotice available={false} held asked={asked} unsaved={false} onReload={vi.fn()} />
      </I18nextProvider>
    );
    const { rerender } = render(notice(1));
    await user.click(await findButton('Più tardi'));
    expect(queryButton('Ricarica')).toBeNull();

    rerender(notice(2));

    expect(queryButton('Ricarica')).not.toBeNull();
  });

  it('warns that reloading loses a game this device is not keeping', async () => {
    const { updates } = updatesIn('available');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    app({ updates, openStore: () => Promise.reject(new Error('blocked')) });

    expect(await screen.findByText(/ricaricando si perdono/)).toBeTruthy();
  });

  it('warns too once a game could not be written', async () => {
    window.location.hash = '#/book/sample';
    const { updates, become } = updatesIn();
    const inner = memoryStore();
    const full: SaveStore = {
      read: inner.read,
      write: () => Promise.reject(new Error('No room')),
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { user } = app({ updates, store: full });
    await startReading(user);

    await become('available');

    expect(await screen.findByText(/ricaricando si perdono/)).toBeTruthy();
  });

  it('does not warn when the games are kept', async () => {
    const { updates } = updatesIn('available');

    app({ updates });

    await screen.findByRole('list');
    expect(screen.queryByText(/ricaricando si perdono/)).toBeNull();
  });

  it('that another window has brought in stops the reading until the page is reloaded', async () => {
    window.location.hash = '#/book/sample';
    const { updates, become } = updatesIn();
    const { user } = app({ updates });
    await startReading(user);

    await become('replaced');

    expect(screen.queryByRole('article')).toBeNull();
    expect(queryButton('Comincia a leggere')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('aggiornato');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ricarica' }));
    await user.click(screen.getByRole('button', { name: 'Ricarica' }));
    expect(updates.apply).toHaveBeenCalled();
  });

  it('that has changed the database is told, instead of a book with no game', async () => {
    window.location.hash = '#/book/sample';
    const reload = vi.fn();
    const updates = createUpdates({
      container: undefined,
      reload,
      stepAside: vi.fn(),
      still: vi.fn(),
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { user } = app({
      updates,
      openStore: () => Promise.reject(new DOMException('newer', 'VersionError')),
    });

    expect((await screen.findByRole('alert')).textContent).toContain('aggiornato');
    expect(queryButton('Comincia a leggere')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ricarica' }));
    expect(reload).toHaveBeenCalled();
  });

  it.each([
    ['game', { game: JSON.stringify({ saveVersion: 99 }) }],
    ['memory', { memory: JSON.stringify({ memoryVersion: 99 }) }],
  ])('is offered when the saved %s was written by a newer one', async (_kind, saved) => {
    window.location.hash = '#/book/sample';
    const store = memoryStore();
    await store.write(story.id, { memory: serializeMemory(emptyMemory(story.id)), ...saved });
    const { updates } = updatesIn();
    const { user } = app({ updates, store });

    expect((await screen.findByRole('alert')).textContent).toContain('versione più recente');
    await user.click(screen.getByRole('button', { name: 'Ricarica' }));

    expect(updates.apply).toHaveBeenCalled();
    expect(await store.read(story.id)).toMatchObject(saved);
  });
});

describe('the invitation to install', () => {
  function install(changes: Partial<InstallEnvironment> = {}) {
    const target = new EventTarget();
    return {
      target,
      install: createInstall({
        target,
        standalone: false,
        ios: false,
        storage: localStorage,
        ...changes,
      }),
    };
  }

  it('appears in the library when the browser can install, and opens its dialog', async () => {
    const env = install();
    const { user } = app({ install: env.install });
    await screen.findByRole('list');
    expect(queryButton('Installa')).toBeNull();
    const prompt = vi.fn(async () => undefined);

    act(
      () =>
        void env.target.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt })),
    );
    // The page may not be listening yet when the browser speaks: it looks again once it does.
    await user.click(await findButton('Installa'));

    expect(prompt).toHaveBeenCalled();
    expect(queryButton('Installa')).toBeNull();
  });

  it('explains how on iOS, and can be dismissed', async () => {
    const env = install({ ios: true });
    const { user } = app({ install: env.install });

    expect(await screen.findByText(/Aggiungi alla schermata Home/)).toBeTruthy();
    expect(queryButton('Installa')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Non ora' }));

    expect(screen.queryByText(/Aggiungi alla schermata Home/)).toBeNull();
  });

  it('is not shown in the installed app', async () => {
    const env = install({ standalone: true, ios: true });
    app({ install: env.install });

    await screen.findByRole('list');

    expect(screen.queryByText(/Aggiungi alla schermata Home/)).toBeNull();
  });
});

describe('the room kept for the notice of a new version', () => {
  it('is there as soon as the notice is, before the browser has drawn anything', async () => {
    // An observer that never reports, as none has when a key is pressed before the first paint.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const height = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.childElementCount > 0 ? 100 : 0;
      });
    const { updates, become } = updatesIn();
    app({ updates });
    await screen.findByRole('heading', { level: 1 });

    await become('available');

    // The height, and room for the ring of the focus and for what rounding to whole pixels loses.
    expect(document.documentElement.style.scrollPaddingBlockEnd).toBe('108px');
    height.mockRestore();
    vi.unstubAllGlobals();
  });
});
