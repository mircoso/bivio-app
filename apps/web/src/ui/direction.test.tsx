/**
 * A book written in a language the interface does not have: every one of its words, wherever it
 * appears, must say which language it is in and which way it is written, and no other word may.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { uiLanguages } from '../i18n';
import { memoryStore } from '../saves/store';
import { italian, modules, story } from '../testing/book';
import { App } from './App';

const MARK = '⁂';

/** Written from right to left, and whichever of these the interface has no file for. */
const FOREIGN = ['ar', 'fa', 'he', 'ur', 'ps', 'yi'].find(
  (code) => !uiLanguages.includes(code),
) as string;

const marked = Object.fromEntries(
  Object.entries(italian).map(([key, text]) => [key, `${MARK}${text}`]),
);
const found = modules('sample', story, { it: italian, [FOREIGN]: marked });
const catalogue = loadCatalogue(found.stories, found.locales);

/** The words on the page that are not said to be what they are. */
function mislabelled(): string[] {
  const wrong: string[] = [];
  const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const element = node.parentElement as HTMLElement;
    const words = (node.textContent ?? '').trim();
    // The list of languages names each one in itself.
    if (!words || element.closest('.choice')) {
      continue;
    }
    const lang = element.closest('[lang]')?.getAttribute('lang');
    const dir = element.closest('[dir]')?.getAttribute('dir');
    const expected = words.includes(MARK)
      ? { lang: FOREIGN, dir: 'rtl' }
      : { lang: 'en', dir: 'ltr' };
    if (lang !== expected.lang || dir !== expected.dir) {
      wrong.push(`${words} (${lang}, ${dir})`);
    }
  }
  return wrong;
}

describe('a book in another language than the interface', () => {
  it('marks its words wherever they appear, from the library to an ending', async () => {
    localStorage.setItem('bivio.language', FOREIGN);
    const user = userEvent.setup();
    const store = memoryStore();
    render(
      <App
        catalogue={catalogue}
        openStore={async () => store}
        newSeed={() => 1}
        preferredLanguages={['en']}
      />,
    );
    const press = (name: string | RegExp) => user.click(screen.getByRole('button', { name }));
    const expectMarked = () => expect(mislabelled()).toEqual([]);

    await screen.findByRole('list');
    expectMarked();

    window.location.hash = '#/book/sample';
    await screen.findByRole('button', { name: 'Start reading' });
    expectMarked();
    await press('Start reading');
    expectMarked();
    await user.type(screen.getByRole('textbox'), 'Ada');
    await press('Confirm');
    // Choices, open and closed, with their reasons, and the calendar.
    expect(screen.getByRole('navigation').textContent).toContain('You need');
    expectMarked();
    await press(/Prendi la lampada/);
    expect(screen.getByRole('status').textContent).toContain('Gained');
    expectMarked();
    await press(/Aspetta/);
    expectMarked();
    await press(/Salta il fosso/);
    await press('Roll the dice');
    expectMarked();
    if (!screen.queryByRole('button', { name: /Affronta il cane/ })) {
      await press('Start again');
      await press(/^Start again$/);
    }
    await press(/Affronta il cane/);
    expectMarked();
    await press('Fight a round');
    expectMarked();
    await press('Flee');
    await press(/Esci/);
    expect(screen.getByText(/You reached the ending/)).toBeTruthy();
    expectMarked();
  });
});
