import { describe, expect, it } from 'vitest';
import { isLanguageTag } from './language';

describe('a language tag', () => {
  it.each([
    'it',
    'en',
    'fil',
    'pt-BR',
    'pt-br',
    'zh-Hant',
    'zh-Hant-TW',
    'es-419',
    'sl-rozaj-biske',
    'de-CH-1901',
  ])('may be %s', (tag) => {
    expect(isLanguageTag(tag)).toBe(true);
  });

  it.each([
    '',
    'pt_BR',
    'IT',
    'i',
    'abcd',
    'en-',
    'en-12',
    'en-a',
    'en US',
    'it ',
    'it.bak',
    'it - Copy',
    'de-rozaj-rozaj',
    'de-1901-1901',
  ])('is never "%s"', (tag) => {
    expect(isLanguageTag(tag)).toBe(false);
  });
});
