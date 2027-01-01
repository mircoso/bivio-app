/** The geographic map of a book that has one, as the reader meets it. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../saves/store';
import { townCatalogue } from '../testing/town';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

const catalogue = townCatalogue();

async function reading() {
  const user = userEvent.setup();
  window.location.hash = '#/book/town-walk';
  render(
    <App
      catalogue={catalogue}
      openStore={async () => memoryStore()}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
    />,
  );
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  const go = async (...labels: string[]) => {
    for (const name of labels) {
      // The answer to a question, which is read first.
      if (name === 'Ricomincia e tieni le scoperte') {
        await readTheQuestion();
      }
      await user.click(screen.getByRole('button', { name }));
    }
  };
  return { user, go };
}

const panel = () => screen.getByRole('dialog', { name: 'Mappa' });
const items = (name: string) =>
  within(within(panel()).getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
const openMap = async (go: (label: string) => Promise<void>) => {
  await go('Mappa');
  return panel();
};

describe('the geographic map', () => {
  it('shows the picture, where the reader is and where they have been, and no more', async () => {
    const { go } = await reading();
    await go('Vai al forno', 'Torna in piazza');

    const map = await openMap(go);

    expect(within(map).getByRole('img').getAttribute('alt')).toContain('Pianta disegnata');
    expect(within(map).getByRole('img').getAttribute('src')).toBe('assets/img/town.svg');
    expect(items('Questa partita')).toEqual(['La piazza · sei qui', 'Il forno']);
    expect(items('Vie')).toEqual(['La piazza – Il forno · percorsa']);
    expect(map.querySelectorAll('.chart-place')).toHaveLength(2);
    for (const unseen of ['La torre', 'Il frutteto', 'La cantina']) {
      expect(document.body.innerHTML).not.toContain(unseen);
    }
    for (const id of ['tower', 'orchard', 'cellar']) {
      expect(map.outerHTML).not.toContain(id);
    }
  });

  it('shows a way as closed only once the reader has seen that it is', async () => {
    const { go } = await reading();
    await go('Vai al frutteto', 'Torna in piazza', 'Mappa');
    expect(items('Vie')).toEqual(['La piazza – Il frutteto · percorsa']);
    expect(panel().querySelector('.chart-cross')).toBeNull();
    await go('Chiudi', 'Leggi il cartello', 'Mappa');

    expect(items('Vie')).toContain('La piazza – Il frutteto · percorsa · chiusa');
    expect(panel().querySelector('.chart-cross')).toBeTruthy();
  });

  it('says where the reader set out from while between two places', async () => {
    const { go } = await reading();
    await go('Vai alla torre');

    await openMap(go);

    expect(items('Questa partita')).toEqual(['La piazza · sei partito da qui']);
    expect(panel().textContent).not.toContain('La torre');
  });

  it('keeps apart what earlier games reached', async () => {
    const { go } = await reading();
    await go(
      'Vai al forno',
      'Torna in piazza',
      'Torna a casa',
      'Ricomincia',
      'Ricomincia e tieni le scoperte',
    );

    await openMap(go);

    expect(items('Questa partita')).toEqual(['La piazza · sei qui']);
    expect(items('Viste in partite precedenti')).toEqual(['Il forno']);
    expect(items('Vie')).toEqual(['La piazza – Il forno · percorsa in una partita precedente']);
  });

  it('turns into a list, grows and shrinks, and brings the reader into view', async () => {
    const { go } = await reading();
    await openMap(go);
    const scrolled = vi.fn();
    const here = panel().querySelector('.chart-place[data-here]') as HTMLElement;
    here.scrollIntoView = scrolled;
    const canvas = panel().querySelector('.chart-canvas') as HTMLElement;

    await go('Centra su di me');
    expect(scrolled).toHaveBeenCalledWith({ block: 'center', inline: 'center' });
    expect(screen.getByRole('button', { name: 'Riduci' })).toHaveProperty('disabled', true);
    scrolled.mockClear();
    await go('Ingrandisci');
    expect(canvas.style.inlineSize).toBe('150%');
    // Zooming does not lose the reader: the map is moved back to them.
    expect(scrolled).toHaveBeenCalledTimes(1);
    scrolled.mockClear();
    await go('Riduci');
    expect(scrolled).toHaveBeenCalledTimes(1);
    await go('Ingrandisci');
    await go('Ingrandisci', 'Ingrandisci');
    expect(screen.getByRole('button', { name: 'Ingrandisci' })).toHaveProperty('disabled', true);
    await go('Elenco');

    expect(within(panel()).queryByRole('img')).toBeNull();
    expect(items('Questa partita')).toEqual(['La piazza · sei qui']);
  });

  it('shows the name of the place of the reader before one that would cover it', async () => {
    const { go } = await reading();
    await go('Vai al forno');
    // As if both names fell on the same spot of a small screen.
    const measure = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 0, right: 40, bottom: 16 } as DOMRect);

    const map = await openMap(go);

    const names = [...map.querySelectorAll<HTMLElement>('.chart-name')];
    expect(names.map((name) => [name.textContent, name.dataset.covered !== undefined])).toEqual([
      ['La piazza', true],
      ['Il forno', false],
    ]);
    // The list still has them all.
    expect(items('Questa partita')).toEqual(['La piazza', 'Il forno · sei qui']);
    measure.mockRestore();
  });

  it('opens and closes with its keys, like the other map', async () => {
    const { user } = await reading();

    await user.keyboard('{Alt>}m{/Alt}');
    expect(panel()).toBeTruthy();
    await user.keyboard('{Alt>}m{/Alt}');

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
