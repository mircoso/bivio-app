/** A book for a child who is learning to read: its pages in pictures, and in capitals. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { App } from './App';

type Json = Record<string, unknown>;

const image = { src: 'images/one.svg', altKey: 'alt' };

function document(extra: Json = {}): Json {
  return {
    formatVersion: 1,
    id: 'little',
    baseLanguage: 'it',
    titleKey: 'title',
    start: 'start',
    endings: { home: { titleKey: 'ending.home' } },
    sections: {
      start: {
        type: 'choices',
        textKey: 'start.text',
        image,
        choices: [{ id: 'go', textKey: 'go', to: 'home' }],
      },
      home: { type: 'ending', textKey: 'home.text', image, ending: 'home' },
    },
    ...extra,
  };
}

const texts = {
  title: 'La ghianda',
  'ending.home': 'A casa',
  'start.text': 'Tilla è nel bosco.',
  'home.text': 'Tilla è a casa.',
  go: 'Vai a casa',
  alt: 'Un bosco',
};

async function read(extra: Json = {}, more: Record<string, string> = {}) {
  const folder = 'stories/little';
  const catalogue = loadCatalogue(
    { [`/${folder}/story.json`]: document(extra) },
    { [`/${folder}/locales/it.json`]: { ...texts, ...more } },
    { [`/${folder}/images/one.svg`]: '/one.svg' },
  );
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={catalogue}
      openStore={async () => memoryStore()}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
    />,
  );
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  await screen.findByRole('navigation');
  return { user, ...view };
}

const screenOf = (container: HTMLElement) => container.firstElementChild as HTMLElement;
const button = (name: string) => screen.queryByRole('button', { name });
const sheetToggle = () => button('Scheda del personaggio');
/** Whether the first comes before the second on the page. */
const before = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '#/book/little');
});

describe('the picture layout', () => {
  const picture = { layout: 'picture' };

  it('says on the screen that it is one', async () => {
    const { container } = await read(picture);

    expect(screenOf(container).getAttribute('data-layout')).toBe('picture');
  });

  it('puts the picture first, then the words and the ways, then the tools', async () => {
    await read(picture);

    const scene = screen.getByRole('img', { name: 'Un bosco' });
    const page = screen.getByRole('article');
    const ways = screen.getByRole('navigation');
    const grownUps = button('Per i grandi') as HTMLElement;

    expect(before(scene, screen.getByRole('status'))).toBe(true);
    expect(before(scene, page)).toBe(true);
    expect(before(page, ways)).toBe(true);
    expect(before(ways, grownUps)).toBe(true);
  });

  it('shows no sheet and no map to a book that has neither', async () => {
    await read(picture);

    expect(sheetToggle()).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(button('Mappa')).toBeNull();
  });

  it('shows the things collected, and no abilities a book does not show', async () => {
    const { user } = await read(
      {
        ...picture,
        stats: { luck: { nameKey: 'stat', initial: 1, hidden: true } },
        items: { acorn: { nameKey: 'item' } },
      },
      { stat: 'Fortuna', item: 'Ghianda' },
    );

    await user.click(sheetToggle() as HTMLElement);

    const sheet = screen.getByRole('complementary');
    expect(sheet.textContent).not.toContain('Caratteristiche');
    expect(sheet.textContent).toContain('Hai con te');
  });

  it('keeps the focus on the new page after a choice', async () => {
    const { user } = await read(picture);

    await user.click(screen.getByRole('button', { name: 'Vai a casa' }));

    expect(window.document.activeElement).toBe(screen.getByRole('article'));
  });
});

describe('the invitation to donate', () => {
  async function endOf(extra: Json) {
    const catalogue = loadCatalogue(
      { '/stories/little/story.json': document(extra) },
      { '/stories/little/locales/it.json': texts },
      { '/stories/little/images/one.svg': '/one.svg' },
    );
    const user = userEvent.setup();
    render(
      <App
        catalogue={catalogue}
        openStore={async () => memoryStore()}
        newSeed={() => 1}
        preferredLanguages={['it-IT']}
        donation={{ due: () => true, shown: () => undefined, never: () => undefined }}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    await user.click(await screen.findByRole('button', { name: 'Vai a casa' }));
    await screen.findByText(/A casa/);
    return screen.queryByRole('region', { name: 'Sostieni bivio' });
  }

  it.each([6, 9])('is not made at the end of a book from %i', async (minAge) => {
    expect(await endOf({ audience: { minAge } })).toBeNull();
  });

  it.each([{ audience: { minAge: 10 } }, { audience: { minAge: 12 } }, {}])(
    'is made otherwise: %j',
    async (extra) => {
      expect(await endOf(extra)).not.toBeNull();
    },
  );
});

describe('the letters of a book', () => {
  it('are asked of the screen, the words being left as written', async () => {
    const { container } = await read({ letters: 'capitals' });

    expect(screenOf(container).getAttribute('data-letters')).toBe('capitals');
    expect(screen.getByRole('article').textContent).toBe('Tilla è nel bosco.');
    expect(button('Vai a casa')).not.toBeNull();
  });

  it('are asked of its entry in the library', async () => {
    window.history.replaceState(null, '', '#/');
    const catalogue = loadCatalogue(
      { '/stories/little/story.json': document({ letters: 'capitals' }) },
      { '/stories/little/locales/it.json': texts },
      { '/stories/little/images/one.svg': '/one.svg' },
    );
    render(
      <App
        catalogue={catalogue}
        openStore={async () => memoryStore()}
        newSeed={() => 1}
        preferredLanguages={['it-IT']}
      />,
    );

    const title = await screen.findByRole('heading', { name: 'La ghianda' });

    expect(title.closest('li')?.getAttribute('data-letters')).toBe('capitals');
  });
});
