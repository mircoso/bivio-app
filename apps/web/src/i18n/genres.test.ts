/** Every genre of the list has a name in every language of the interface, and no other. */
import { GENRES } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { createI18n, uiLanguages } from '.';

describe('the names of the genres', () => {
  it.each(uiLanguages)('are all given in %s', (language) => {
    const names = createI18n(language).getResourceBundle(language, 'translation') as {
      genre: Record<string, string>;
    };

    expect(Object.keys(names.genre).sort()).toEqual([...GENRES].sort());
    expect(Object.values(names.genre).every((name) => name.trim() !== '')).toBe(true);
  });
});
