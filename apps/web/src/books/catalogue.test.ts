import { describe, expect, it } from 'vitest';
import { english, italian, modules, sampleBook, story } from '../testing/book';
import { bookText, loadCatalogue, type Book } from './catalogue';

const found = (...folders: ReturnType<typeof modules>[]) =>
  loadCatalogue(
    Object.assign({}, ...folders.map((folder) => folder.stories)),
    Object.assign({}, ...folders.map((folder) => folder.locales)),
  );

describe('the catalogue of books', () => {
  it('has one book for each story folder, with the languages of its locale files', () => {
    const second = { ...story, id: 'second' };
    const catalogue = found(
      modules('sample', story, { it: italian, en: english }),
      modules('second', second, { it: italian, fr: english, de: english }),
    );

    expect(catalogue.broken).toEqual([]);
    expect(catalogue.books.map((book) => [book.id, book.languages])).toEqual([
      ['sample', ['it', 'en']],
      ['second', ['it', 'de', 'fr']],
    ]);
  });

  it.each([
    ['a story that does not follow the format', modules('bad', { id: 'bad' }, { it: italian })],
    ['a locale that is not a list of texts', modules('bad', story, { it: ['x'] })],
    ['no locale in the base language', modules('bad', story, { en: english })],
  ])('leaves aside a folder with %s, and keeps the others', (_label, bad) => {
    const catalogue = found(modules('second', { ...story, id: 'second' }, { it: italian }), bad);

    expect(catalogue.books.map((book) => book.id)).toEqual(['second']);
    expect(catalogue.broken).toEqual(['bad']);
  });

  it('gives each book its own picture, also when two name theirs alike', () => {
    const cover = { src: 'images/cover.svg', altKey: 'story.title' };
    const one = modules('one', { ...story, id: 'one', cover }, { it: italian });
    const two = modules('two', { ...story, id: 'two', cover }, { it: italian });

    const catalogue = loadCatalogue(
      { ...one.stories, ...two.stories },
      { ...one.locales, ...two.locales },
      {
        '../stories/one/images/cover.svg': '/assets/img/first.svg',
        '../stories/two/images/cover.svg': '/assets/img/second.svg',
      },
    );

    expect(catalogue.books.map((book) => [book.id, book.images.get(cover.src)])).toEqual([
      ['one', '/assets/img/first.svg'],
      ['two', '/assets/img/second.svg'],
    ]);
  });

  it('skips and reports a locale file whose name is not a language tag', () => {
    const catalogue = found(modules('sample', story, { it: italian, pt_BR: english }));

    expect(catalogue.books[0]?.languages).toEqual(['it']);
    expect(catalogue.books[0]?.locales.has('pt_BR')).toBe(false);
    expect(catalogue.skipped).toEqual(['sample/locales/pt_BR.json']);
  });

  it('keeps only the first of two books with the same id, since they would share their saves', () => {
    const catalogue = found(
      modules('one', story, { it: italian }),
      modules('two', story, { it: italian }),
    );

    expect(catalogue.books).toHaveLength(1);
    expect(catalogue.broken).toEqual(['two']);
  });
});

describe('the texts of a book', () => {
  it('are in the language asked for, with the answers of the reader filled in', () => {
    const text = bookText(sampleBook(), 'en');

    expect(text.language).toBe('en');
    expect(text('hall.text', { name: 'Ada' })).toBe('Hello Ada, you are in the hall.');
  });

  it('fall back to the base language of the book when the language is not there', () => {
    const text = bookText(sampleBook(), 'fr');

    expect(text.language).toBe('it');
    expect(text('title')).toBe('Il libro di prova');
  });

  it('come from the base language one by one, where a language lacks some', () => {
    const partial = { 'story.title': 'A title' };
    const [book] = found(modules('sample', story, { it: italian, en: partial })).books;
    const text = bookText(book as Book, 'en');

    expect(text('story.title')).toBe('A title');
    expect(text('hall.wait')).toBe('Aspetta');
  });

  it('use a regional variant of a language the book has', () => {
    expect(bookText(sampleBook(), 'en-GB').language).toBe('en');
  });
});
