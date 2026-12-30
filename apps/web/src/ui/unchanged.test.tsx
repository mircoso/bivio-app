/**
 * A book that asks for no layout and no letters is shown exactly as before they existed. The
 * snapshot was written before the change: it is only to be updated when the reader of every book
 * is meant to change.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '#/book/sample');
});

describe('a book that asks for nothing', () => {
  it('is read on a page as it was', async () => {
    const all = modules('sample', story, { it: italian, en: english });
    const user = userEvent.setup();
    const { container } = render(
      <App
        catalogue={loadCatalogue(all.stories, all.locales)}
        openStore={async () => memoryStore()}
        newSeed={() => 1}
        preferredLanguages={['it-IT']}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Conferma' }));
    await screen.findByRole('navigation');

    const shown = (container.firstElementChild as HTMLElement).outerHTML
      // Ids React makes and the hour of the save are not the page.
      .replace(/_r_\w+_|«r\w+»|:r\w+:/g, 'ID')
      .replace(/\d\d:\d\d(:\d\d)?/g, 'TIME');

    expect(shown.replace(/></g, '>\n<')).toMatchSnapshot();
  });
});
