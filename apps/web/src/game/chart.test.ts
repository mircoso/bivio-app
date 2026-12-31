/** What the geographic map is given of a game: names and places, and nothing not yet reached. */
import { emptyMemory, type GameState } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { bookText, type Book } from '../books/catalogue';
import { areaTownCatalogue } from '../testing/area-town';
import { sampleBook } from '../testing/book';
import { townCatalogue } from '../testing/town';
import { chartData } from './chart';

const town = townCatalogue().books[0] as Book;
const text = bookText(town, 'it');

function after(...choices: string[]): GameState {
  return choices.reduce(
    (state, choice) => town.engine.reduce(state, { type: 'choose', choice }),
    town.engine.start({ seed: 1, memory: emptyMemory(town.id) }),
  );
}

describe('the data of the geographic map', () => {
  it('is nothing for a book with no map', () => {
    const book = sampleBook();

    expect(chartData(book, book.engine.start({ seed: 1 }), bookText(book, 'it'))).toBeNull();
  });

  it('has the picture with its words, and the places reached by their names', () => {
    const data = chartData(town, after('bakery', 'back'), text);

    expect(data).toEqual({
      image: {
        address: 'assets/img/town.svg',
        alt: 'Pianta disegnata di un borgo: strade, tetti e un prato.',
        width: 800,
        height: 600,
      },
      places: [
        { name: 'La piazza', x: 400, y: 300, thisRun: true, here: 'at' },
        { name: 'Il forno', x: 120, y: 130, thisRun: true, here: null },
      ],
      routes: [{ from: 0, to: 1, walked: 'now', closed: false }],
    });
  });

  it('holds nothing of a place not reached: no name, id or position', () => {
    const data = JSON.stringify(chartData(town, after('bakery', 'back'), text));

    for (const unseen of ['torre', 'frutteto', 'cantina', 'tower', 'orchard', 'cellar', '680']) {
      expect(data).not.toContain(unseen);
    }
  });

  it('gives the names in the language read', () => {
    const data = chartData(town, after(), bookText(town, 'en'));

    expect(data?.places.map((place) => place.name)).toEqual(['The square']);
  });
});

describe('the data of a map drawn by areas', () => {
  const book = areaTownCatalogue().books[0] as Book;
  const words = bookText(book, 'it');

  it('has the areas uncovered, by their names, and no id of the story', () => {
    const state = book.engine.reduce(book.engine.start({ seed: 1, memory: emptyMemory(book.id) }), {
      type: 'choose',
      choice: 'bakery',
    });
    const data = chartData(book, state, words);

    expect(data?.areas?.map(({ name, thisRun, fresh }) => ({ name, thisRun, fresh }))).toEqual([
      { name: 'Il centro', thisRun: true, fresh: false },
      { name: 'La contrada dei fornai', thisRun: true, fresh: true },
    ]);
    for (const hidden of ['centre', 'ovens', 'gardens', 'vaults', 'area.']) {
      expect(JSON.stringify(data)).not.toContain(hidden);
    }
  });

  it('has none for a map that declares none', () => {
    expect(chartData(town, after('bakery'), text)).not.toHaveProperty('areas');
  });
});
