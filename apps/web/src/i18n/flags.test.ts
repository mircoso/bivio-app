import { describe, expect, it } from 'vitest';
import { flagOf } from './flags';

describe('the flag of a language', () => {
  it.each(['it', 'en', 'es', 'fr', 'de', 'zh'])('is drawn for %s, in any region', (language) => {
    const flag = flagOf(language);

    expect(flag?.shapes.length).toBeGreaterThan(1);
    expect(flagOf(`${language}-CH`)).toBe(flag);
    expect(flagOf(language.toUpperCase())).toBe(flag);
  });

  it('differs from one language to another', () => {
    const drawn = ['it', 'en', 'es', 'fr', 'de', 'zh'].map((code) => JSON.stringify(flagOf(code)));

    expect(new Set(drawn).size).toBe(drawn.length);
  });

  it('is none for a language without one known', () => {
    // Traditional Chinese is read where the flag of the simplified script is not one's own.
    expect(['qaa', 'ar', 'not a tag', '', 'zh-TW', 'zh-Hant', 'zh-HK'].map(flagOf)).toEqual(
      Array(7).fill(null),
    );
  });
});
