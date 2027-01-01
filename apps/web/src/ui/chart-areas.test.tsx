/** A map drawn by areas, as the reader meets it: covered until they have been there. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryStore } from '../saves/store';
import { areaTownCatalogue, AREA_NAMES } from '../testing/area-town';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

beforeEach(() => window.localStorage.clear());

async function reading(catalogue = areaTownCatalogue()) {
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
const all = (selector: string) => [...panel().querySelectorAll(selector)];
const holes = () => all('.chart-fog mask polygon').map((one) => one.getAttribute('points'));
const labels = () => all('.chart-area-name').map((one) => one.textContent);

const CENTRE = '250,0 550,0 550,600 250,600';
const OVENS = '0,0 250,0 250,300 0,300';
const ROCK = '550,0 800,0 800,300 550,300';

/** Names and corners of the areas, none of which may show before their turn. */
function expectUnsaid(...names: (keyof typeof AREA_NAMES)[]) {
  for (const name of names) {
    expect(document.body.innerHTML).not.toContain(AREA_NAMES[name]);
  }
}

describe('a map drawn by areas', () => {
  it('is covered but for the area of the first page, and says nothing of the others', async () => {
    const { go } = await reading();

    await go('Mappa');

    expect(holes()).toEqual([CENTRE]);
    expect(labels()).toEqual(['Il centro']);
    expect(items('Aree scoperte')).toEqual(['Il centro']);
    expectUnsaid('area.ovens', 'area.gardens', 'area.rock');
    for (const corners of [OVENS, ROCK, '800,', '250,300 250,600 0,600']) {
      expect(panel().outerHTML).not.toContain(corners);
    }
    expect(within(panel()).getByText(/restano velate/)).toBeTruthy();
    // The fog is part of the drawing, which the list stands for.
    expect(panel().querySelector('.chart-fog')?.closest('[aria-hidden="true"]')).toBeTruthy();
  });

  it('uncovers an area as the reader comes to it, and only then names it', async () => {
    const { go } = await reading();

    await go('Vai al forno', 'Mappa');
    expect(holes()).toEqual([CENTRE, OVENS]);
    expect(items('Aree scoperte')).toEqual(['Il centro', 'La contrada dei fornai']);
    // Come into just now: it appears with a fade, which the style leaves out with less motion.
    expect(all('.chart-fresh').map((one) => one.getAttribute('points'))).toEqual([OVENS]);
    await go('Chiudi', 'Torna in piazza', 'Mappa');
    expect(all('.chart-fresh')).toEqual([]);
    expectUnsaid('area.gardens', 'area.rock');
  });

  it('uncovers the area of a page between two places, without the place', async () => {
    const { go } = await reading();

    await go('Vai alla torre', 'Mappa');

    expect(holes()).toEqual([CENTRE, ROCK]);
    expect(labels()).toEqual(['Il centro', 'La rocca']);
    expect(all('.chart-place')).toHaveLength(1);
    expect(document.body.innerHTML).not.toContain('La torre');
  });

  it('draws the ways over the fog, and only where the picture is uncovered', async () => {
    const { go } = await reading();
    await go('Vai al forno', 'Mappa');

    const way = panel().querySelector('[data-walked="now"]') as Element;
    const fog = panel().querySelector('.chart-fog') as Element;
    // Over the veil, so that a way through a part seen earlier is read as any other.
    expect(fog.compareDocumentPosition(way) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const clipped = way.closest('[clip-path]') as Element;
    const id = /^url\(#(.+)\)$/.exec(clipped.getAttribute('clip-path') ?? '')?.[1];
    const clip = panel().querySelector(`clipPath[id="${id}"]`) as Element;
    expect([...clip.querySelectorAll('polygon')].map((one) => one.getAttribute('points'))).toEqual([
      CENTRE,
      OVENS,
    ]);
    // Every way is, so nothing of one reaches a covered part.
    expect(all('[data-walked]').every((one) => clipped.contains(one))).toBe(true);
  });

  it('keeps the names over the picture where they are in a script written the other way', async () => {
    const { go } = await reading();
    await go('Vai al forno', 'Mappa');

    for (const label of all('.chart-name, .chart-area-name')) {
      // What is placed is placed as the picture is drawn: only the words have a direction.
      expect(label.hasAttribute('dir')).toBe(false);
      expect(label.firstElementChild?.getAttribute('dir')).toBe('ltr');
      expect(label.firstElementChild?.getAttribute('lang')).toBe('it');
      expect(label.firstElementChild?.textContent).toBe(label.textContent);
    }
  });

  it('leaves out the cross of a closed way where it would fall on a covered part', async () => {
    const { go } = await reading(
      areaTownCatalogue([
        {
          between: ['square', 'orchard'],
          // Half way along it is under the veil of a part never entered.
          via: [
            [700, 480],
            [700, 580],
            [150, 580],
          ],
          closed: { seenIn: ['notice'] },
        },
      ]),
    );

    await go('Vai al frutteto', 'Torna in piazza', 'Leggi il cartello', 'Mappa');

    expect(all('.chart-cross')).toEqual([]);
    expect(items('Vie')).toEqual(['La piazza – Il frutteto · percorsa · chiusa']);
  });

  it('shows faintly, outlined and said so, what only earlier games reached', async () => {
    const { go } = await reading();
    await go(
      'Vai al forno',
      'Torna in piazza',
      'Torna a casa',
      'Ricomincia',
      'Ricomincia e tieni le scoperte',
      'Mappa',
    );

    expect(items('Aree scoperte')).toEqual([
      'Il centro',
      'La contrada dei fornai · vista in una partita precedente',
    ]);
    // Told apart by more than its shade: by a dashed outline.
    expect(all('.chart-outline').map((one) => one.getAttribute('points'))).toEqual([OVENS]);
    expect(all('.chart-fog mask [data-veil="earlier"] polygon')).toHaveLength(1);
    expect(within(panel()).getByText(/partite precedenti, sotto un velo/)).toBeTruthy();
  });

  it('draws a way through its points, with the cross of a closed one along it', async () => {
    const { go } = await reading(
      areaTownCatalogue([
        { between: ['square', 'orchard'], via: [[250, 480]], closed: { seenIn: ['notice'] } },
      ]),
    );

    await go('Vai al frutteto', 'Torna in piazza', 'Leggi il cartello', 'Mappa');

    const line = panel().querySelector('polyline[data-walked="now"]');
    expect(line?.getAttribute('points')).toBe('400,300 250,480 150,480');
    const cross = panel().querySelector<HTMLElement>('.chart-cross');
    // Half way along the drawing, not half way between the two places.
    expect(Number.parseFloat(cross?.style.insetBlockStart ?? '')).toBeGreaterThan(70);
  });
});
