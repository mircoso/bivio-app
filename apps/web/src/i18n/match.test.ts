import { describe, expect, it } from 'vitest';
import { matchLanguage, preferredLanguage } from './match';

describe('matching a language', () => {
  it.each([
    ['it', ['en', 'it'], 'it'],
    ['it-IT', ['en', 'it'], 'it'],
    ['EN', ['en', 'it'], 'en'],
    ['pt', ['pt-BR', 'en'], 'pt-BR'],
    ['fr', ['en', 'it'], undefined],
  ])('finds %s among %j', (wanted, available, expected) => {
    expect(matchLanguage(wanted, available)).toBe(expected);
  });

  it('takes the first of the reader’s languages that there is', () => {
    expect(preferredLanguage(['fr-CH', 'it-CH', 'en'], ['en', 'it'], 'en')).toBe('it');
    expect(preferredLanguage(['fr'], ['en', 'it'], 'en')).toBe('en');
  });
});

describe('two variants of one language', () => {
  it('are told apart: the one asked for is chosen over the one listed first', () => {
    expect(matchLanguage('pt-BR', ['pt-PT', 'pt-BR'])).toBe('pt-BR');
    expect(matchLanguage('PT-br', ['pt-PT', 'pt-BR'])).toBe('pt-BR');
  });
});
