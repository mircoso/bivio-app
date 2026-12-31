/** The words a book shouts or whispers, and those of its own it gives to the app's. */
import { describe, expect, it } from 'vitest';
import { readAbout } from './about';
import { checkStory } from './check';
import { StoryFormatError } from './errors';
import { parseStory } from './parse';
import { splitSounds } from './sounds';
import { choice, choices, ending, rawStory } from './testing/story';

const book = (extra: Record<string, unknown> = {}) =>
  rawStory({ start: choices([choice('go', 'end')]), end: ending('victory') }, extra);

const refused = (document: unknown) => {
  try {
    parseStory(document);
    return false;
  } catch (error) {
    return error instanceof StoryFormatError;
  }
};

const sounds = { big: ['HIC!'], small: ['Hic!'] };

describe('the sounds of a book', () => {
  it('are optional, and taken when given', () => {
    expect(parseStory(book())).not.toHaveProperty('sounds');
    expect(parseStory(book({ sounds })).sounds).toEqual(sounds);
    expect(readAbout({ sounds }).sounds).toEqual(sounds);
  });

  it('cannot be both loud and quiet, or say nothing', () => {
    expect(refused(book({ sounds: { big: ['HIC!'], small: ['HIC!'] } }))).toBe(true);
    expect(refused(book({ sounds: { big: [''] } }))).toBe(true);
    expect(refused(book({ sounds: { huge: ['HIC!'] } }))).toBe(true);
  });

  it('are found in a text as whole words, in the case they are written in', () => {
    expect(splitSounds('«Hic!» HIC! hic! CHIC! HIC! HIC!', sounds)).toEqual([
      { text: '«' },
      { text: 'Hic!', size: 'small' },
      { text: '» ' },
      { text: 'HIC!', size: 'big' },
      { text: ' hic! CHIC! ' },
      { text: 'HIC!', size: 'big' },
      { text: ' ' },
      { text: 'HIC!', size: 'big' },
    ]);
    expect(splitSounds('Niente.', undefined)).toEqual([{ text: 'Niente.' }]);
  });

  it('take the longest first, and are words, not patterns', () => {
    expect(splitSounds('Hic hic hurra!', { big: ['Hic', 'Hic hic'] })).toEqual([
      { text: 'Hic hic', size: 'big' },
      { text: ' hurra!' },
    ]);
    expect(splitSounds('Bum? Bu (e) Bum?', { small: ['Bum?', '(e)'] })).toEqual([
      { text: 'Bum?', size: 'small' },
      { text: ' Bu ' },
      { text: '(e)', size: 'small' },
      { text: ' ' },
      { text: 'Bum?', size: 'small' },
    ]);
  });
});

describe('the words of a book for the app', () => {
  const texts = {
    'story.title': 'Titolo',
    'ending.victory': 'Vittoria',
    'choice.go': 'Vai',
    'section.text': 'HIC!',
  };
  const found = (
    extra: Record<string, unknown>,
    more: Record<string, string>,
    en?: Record<string, string>,
  ) => {
    const it = { ...texts, ...more };
    return checkStory({ story: book(extra), locales: en ? { it, en } : { it } }).map(
      ({ code, location }) => [code, location.path],
    );
  };
  const titled = { titleKey: 'story.title' };

  it('are texts the story need not use', () => {
    const own = {
      'ui.sheet.open': 'La borsa',
      'ui.changes.noteAdded': 'Nuovo amico: {note}!',
      'ui.changes.gained': 'Prendi: {name}',
    };

    expect(found(titled, own)).not.toContainEqual(expect.arrayContaining(['unused-text-key']));
    expect(found(titled, own)).not.toContainEqual(
      expect.arrayContaining(['undeclared-placeholder']),
    );
  });

  it('are told when mistyped, or with a gap the app cannot fill', () => {
    expect(found(titled, { 'ui.sheet.opne': 'x' })).toContainEqual([
      'unused-text-key',
      'ui.sheet.opne',
    ]);
    expect(found(titled, { 'ui.sheet.open': '{note}' })).toContainEqual([
      'undeclared-placeholder',
      'ui.sheet.open',
    ]);
  });

  it('are asked of every language once one has them', () => {
    expect(found(titled, { 'ui.sheet.open': 'La borsa' }, texts)).toContainEqual([
      'key-set-mismatch',
      'ui.sheet.open',
    ]);
  });

  it('include a warning for a sound no text makes', () => {
    expect(found({ sounds: { big: ['HIC!'], small: ['Pio!'] } }, {})).toContainEqual([
      'unused-sound',
      'sounds.small',
    ]);
    expect(found({ sounds: { big: ['HIC!'] } }, {})).not.toContainEqual(
      expect.arrayContaining(['unused-sound']),
    );
  });
});
