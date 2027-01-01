// @vitest-environment happy-dom
/** Starting a book again: keeping what earlier games found, or from nothing. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { memoryStore, type SaveStore } from '../saves/store';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

const FROM_NOTHING = 'Ricomincia da zero';
const KEEPING = 'Ricomincia e tieni le scoperte';

function app(store: SaveStore = memoryStore()) {
  const user = userEvent.setup();
  const folder = modules('sample', story, { it: italian, en: english });
  render(
    <App
      catalogue={loadCatalogue(folder.stories, folder.locales)}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
    />,
  );
  window.location.hash = '#/book/sample';
  return { user, store };
}

const button = (name: string) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog', { name: 'Ricominciare?' });
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const offered = () =>
  within(dialog())
    .getAllByRole('button')
    .map((one) => one.textContent);
const memoryOf = async (store: SaveStore) =>
  JSON.parse((await store.read('sample')).memory as string).memory;

async function begin(store?: SaveStore) {
  const started = app(store);
  await started.user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  return started;
}

async function inTheHall(store?: SaveStore) {
  const started = await begin(store);
  await started.user.type(screen.getByRole('textbox', { name: 'La tua risposta' }), 'Ada');
  await started.user.click(button('Conferma'));
  return started;
}

describe('starting again', () => {
  it('asks the one question while there is nothing to forget', async () => {
    const { user } = await begin();

    await user.click(button('Ricomincia'));

    expect(offered()).toEqual(['Continua a leggere', 'Ricomincia']);
  });

  it('offers both ways and the way out, which Escape takes too', async () => {
    const { user } = await inTheHall();

    await user.click(button('Ricomincia'));

    expect(offered()).toEqual(['Continua a leggere', FROM_NOTHING, KEEPING]);
    expect(dialog().textContent).toContain('I salvataggi restano.');
    // Loading a save of before brings back the places of its game.
    expect(dialog().textContent).not.toContain('tornano');
    fireEvent(dialog(), new Event('cancel', { cancelable: true }));
    await screen.findByText(/Ciao Ada/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('from nothing forgets what was found and shows the first page', async () => {
    const { user, store } = await inTheHall();

    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(inDialog(FROM_NOTHING));

    expect(await screen.findByRole('textbox', { name: 'La tua risposta' })).toBeTruthy();
    expect(await memoryOf(store)).toMatchObject({ visited: ['start'], passages: [], era: 1 });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeping what was found remembers the places of the game given up', async () => {
    const { user, store } = await inTheHall();

    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(inDialog(KEEPING));

    expect(screen.getByRole('textbox', { name: 'La tua risposta' })).toBeTruthy();
    expect(await memoryOf(store)).toMatchObject({ visited: ['start', 'hall'], era: 0 });
  });

  it('offers the same on an ending, where it does not speak of a game to lose', async () => {
    const { user, store } = await inTheHall();
    await user.click(button('Esci'));

    await user.click(button('Ricomincia'));

    // There is nothing left to go on reading.
    expect(offered()).toEqual(['Annulla', FROM_NOTHING, KEEPING]);
    expect(dialog().textContent).not.toContain('andrà persa');
    await readTheQuestion();
    await user.click(inDialog(FROM_NOTHING));
    expect(await screen.findByRole('textbox', { name: 'La tua risposta' })).toBeTruthy();
    expect((await memoryOf(store)).endings).toEqual([]);
  });

  it('is offered on the page of the book too, and opens the reading', async () => {
    const { user, store } = await inTheHall();
    window.location.hash = '#/book/sample';
    await screen.findByRole('button', { name: 'Continua a leggere' });

    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(inDialog(FROM_NOTHING));

    expect(await screen.findByRole('textbox', { name: 'La tua risposta' })).toBeTruthy();
    expect(window.location.hash).toBe('#/book/sample/read');
    expect((await memoryOf(store)).visited).toEqual(['start']);
  });

  it('asks on the page of the book too, after an ending', async () => {
    const { user, store } = await inTheHall();
    await user.click(button('Esci'));
    window.location.hash = '#/book/sample';

    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    expect(offered()).toEqual(['Annulla', FROM_NOTHING, KEEPING]);
    await readTheQuestion();
    await user.click(inDialog('Annulla'));
    expect(window.location.hash).toBe('#/book/sample');

    await user.click(button('Comincia a leggere'));
    await readTheQuestion();
    await user.click(inDialog(FROM_NOTHING));
    expect(await screen.findByRole('textbox', { name: 'La tua risposta' })).toBeTruthy();
    expect((await memoryOf(store)).endings).toEqual([]);
  });

  it('does not bring back a reader who has left while it was being written', async () => {
    const store = memoryStore();
    const { user } = await inTheHall(store);
    const write = store.write;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    store.write = async (...args) => {
      await held;
      await write(...args);
    };

    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(inDialog(FROM_NOTHING));
    await act(async () => {
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await act(async () => release());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect((await memoryOf(store)).visited).toEqual(['start']);
    expect(window.location.hash).toBe('#/');
  });

  it('does not bring back a reader who has left while the game was being read', async () => {
    const store = memoryStore();
    const { user } = await inTheHall(store);
    await act(async () => {
      window.location.hash = '#/book/sample';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const carryOn = await screen.findByRole('button', { name: 'Continua a leggere' });
    const read = store.read;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    store.read = async (storyId) => {
      await held;
      return read(storyId);
    };

    await user.click(carryOn);
    await act(async () => {
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await act(async () => release());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(window.location.hash).toBe('#/');
  });

  it('says when it could not forget, and leaves the game where it was', async () => {
    const store = memoryStore();
    const { user } = await inTheHall(store);
    store.write = () => Promise.reject(new Error('quota'));

    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(inDialog(FROM_NOTHING));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Non è stato possibile dimenticare: la partita è rimasta com’era.',
    );
    expect(screen.getByRole('article').textContent).toContain('Ciao Ada');
  });
});
