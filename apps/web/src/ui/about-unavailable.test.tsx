/** The texts of the licences are fetched when asked for: they may fail to come. */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../saves/store';
import { sampleBook } from '../testing/book';
import { App } from './App';

vi.mock('../about/texts', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

describe('the page about the app without the texts of the licences', () => {
  it('says so, and keeps the rest', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.location.hash = '#/about';
    render(
      <App
        catalogue={{ books: [sampleBook()], broken: [], skipped: [] }}
        openStore={async () => memoryStore()}
        newSeed={() => 1}
        preferredLanguages={['it']}
      />,
    );

    expect((await screen.findByRole('alert')).textContent).toContain('Ricarica la pagina');
    expect(screen.getByText('Copyright (C) 2026 Mirco Solato')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sorgenti su GitHub' })).toBeTruthy();
  });
});
