/** A book in capitals is for a child who spells them out one by one: long ones are told. */
import { describe, expect, it } from 'vitest';
import { choice, choices, ending } from '../testing/story';
import {
  BEGINNER_LABEL_CHARS,
  BEGINNER_LINE_CHARS,
  BEGINNER_WORD_LETTERS,
  checkStory,
} from './index';

type Json = Record<string, unknown>;

const book = (extra: Json = {}): Json => ({
  formatVersion: 1,
  id: 'sample',
  baseLanguage: 'it',
  titleKey: 'story.title',
  start: 'start',
  endings: { victory: { titleKey: 'ending.victory' } },
  sections: { start: choices([choice('go', 'end')]), end: ending('victory') },
  ...extra,
});

const texts = (changes: Json = {}) => ({
  'story.title': 'Titolo',
  'ending.victory': 'Vittoria',
  'choice.go': 'Vai',
  'section.text': 'Testo breve.',
  ...changes,
});

const check = (story: Json, it: Json) =>
  checkStory({ story, locales: { it } }).map(({ code, level, location }) => [
    code,
    level,
    location.path,
  ]);

const capitals = book({ letters: 'capitals' });
const word = 'a'.repeat(BEGINNER_WORD_LETTERS);
const line = (length: number) => 'e via '.repeat(60).slice(0, length);

describe('a book in capitals', () => {
  it('says nothing of the texts within the measure', () => {
    const within = texts({
      'choice.go': line(BEGINNER_LABEL_CHARS),
      'section.text': `${line(BEGINNER_LINE_CHARS)}\n«${word}!»`,
    });

    expect(check(capitals, within)).toEqual([]);
  });

  it('warns of a word too long to spell out, not counting what is around it', () => {
    expect(check(capitals, texts({ 'story.title': `${word}a!` }))).toEqual([
      ['long-word', 'warning', 'story.title'],
    ]);
  });

  it('warns of a choice and of a paragraph too long', () => {
    const long = texts({
      'choice.go': line(BEGINNER_LABEL_CHARS + 1),
      'section.text': `breve\n${line(BEGINNER_LINE_CHARS + 1)}`,
    });

    expect(check(capitals, long)).toEqual([
      ['long-line', 'warning', 'section.text'],
      ['long-line', 'warning', 'choice.go'],
    ]);
  });

  it('asks nothing of a book in ordinary letters', () => {
    expect(check(book(), texts({ 'story.title': `${word}a` }))).toEqual([]);
  });
});
