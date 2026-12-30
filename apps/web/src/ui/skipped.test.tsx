import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../saves/store';
import { catalogueOf } from '../testing/book';
import { App } from './App';

vi.mock('../i18n', async (original) => ({
  ...(await original<typeof import('../i18n')>()),
  skippedUiFiles: ['src/locales/pt_BR.json'],
}));

describe('a language of the interface that is not one', () => {
  it('is left out, and the library says which file', async () => {
    const store = memoryStore();
    render(
      <App
        catalogue={catalogueOf()}
        openStore={async () => store}
        newSeed={() => 1}
        preferredLanguages={['it-IT']}
      />,
    );

    expect((await screen.findByText(/non si è potuta leggere/)).textContent).toContain(
      'src/locales/pt_BR.json',
    );
  });
});
