/**
 * The map of a book that declares no areas is drawn exactly as before areas existed. The snapshot
 * was written before the change: it is only to be updated when the map of every book is meant to
 * change.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../saves/store';
import { townCatalogue } from '../testing/town';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

describe('the map of a book with no areas', () => {
  it('is drawn as it was, with places of this game and of an earlier one', async () => {
    window.localStorage.clear();
    window.location.hash = '#/book/town-walk';
    const user = userEvent.setup();
    render(
      <App
        catalogue={townCatalogue()}
        openStore={async () => memoryStore()}
        newSeed={() => 1}
        preferredLanguages={['it-IT']}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    for (const name of [
      'Vai al forno',
      'Torna in piazza',
      'Torna a casa',
      'Ricomincia',
      'Ricomincia e tieni le scoperte',
      'Vai al frutteto',
      'Torna in piazza',
      'Leggi il cartello',
      'Mappa',
    ]) {
      // The answer to a question, which is read first.
      if (name === 'Ricomincia e tieni le scoperte') {
        await readTheQuestion();
      }
      await user.click(screen.getByRole('button', { name }));
    }

    const shown = screen
      .getByRole('dialog', { name: 'Mappa' })
      .outerHTML // Ids React makes are not the map.
      .replace(/_r_\w+_|«r\w+»|:r\w+:/g, 'ID');

    expect(shown.replace(/></g, '>\n<')).toMatchSnapshot();
  });
});
