/**
 * The map of where the reader has been. Nothing of a place they have not seen may be in it: not
 * its name, not its words, not its pictures, not how many there are.
 */
import type { Action, GameMemory, GameState } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { bookText, loadCatalogue, type Book } from '../books/catalogue';
import { modules } from '../testing/book';
import { discoveriesOf } from './discoveries';
import { mapOf, placeOf } from './map';

const picture = (name: string) => ({ src: `images/${name}.svg`, altKey: `alt.${name}` });
const to = (id: string, target: string, extra = {}) => ({
  id,
  textKey: `choice.${id}`,
  to: target,
  ...extra,
});
const place = (name: string, list: unknown[], extra = {}) => ({
  type: 'choices',
  titleKey: `place.${name}`,
  textKey: `text.${name}`,
  choices: list,
  ...extra,
});

const story = {
  formatVersion: 1,
  id: 'maze',
  baseLanguage: 'it',
  titleKey: 'title',
  start: 'gate',
  keywords: ['told'],
  endings: { out: { titleKey: 'ending.out' }, deep: { titleKey: 'ending.deep' } },
  secrets: { pearl: { titleKey: 'secret.pearl' }, crown: { titleKey: 'secret.crown' } },
  sections: {
    gate: place('gate', [
      to('in', 'yard', { effects: [{ type: 'discoverSecret', secret: 'pearl' }] }),
      to('whisper', 'vault', {
        when: { type: 'keyword', keyword: 'told' },
        ifLocked: 'hide',
      }),
      to('climb', 'tower', { when: { type: 'keyword', keyword: 'told' } }),
    ]),
    // No title: it is known by a number.
    yard: {
      type: 'choices',
      textKey: 'text.yard',
      image: picture('yard'),
      choices: [to('back', 'gate'), to('leave', 'road'), to('dig', 'cellar')],
    },
    road: { type: 'ending', titleKey: 'place.road', textKey: 'text.road', ending: 'out' },
    cellar: place('cellar', [to('on', 'abyss')], { image: picture('cellar') }),
    tower: place('tower', [to('down', 'gate')]),
    vault: place('vault', [to('rest', 'abyss')]),
    abyss: { type: 'ending', titleKey: 'place.abyss', textKey: 'text.abyss', ending: 'deep' },
  },
};

const names = Object.keys(story.sections);
const texts = Object.fromEntries(
  [
    'title',
    'ending.out',
    'ending.deep',
    'secret.pearl',
    'secret.crown',
    'choice.in',
    'choice.whisper',
    'choice.climb',
    'choice.back',
    'choice.leave',
    'choice.dig',
    'choice.on',
    'choice.down',
    'choice.rest',
    'alt.yard',
    'alt.cellar',
    ...names.map((name) => `text.${name}`),
    ...names.filter((name) => name !== 'yard').map((name) => `place.${name}`),
  ].map((key) => [key, `«${key}»`]),
);

function maze(): Book {
  const found = modules('maze', story, { it: texts });
  const [book] = loadCatalogue(found.stories, found.locales, {
    '../../../stories/maze/images/yard.svg': 'assets/yard.svg',
    '../../../stories/maze/images/cellar.svg': 'assets/cellar.svg',
  }).books;
  if (!book) {
    throw new Error('The maze does not load');
  }
  return book;
}

const book = maze();
const text = bookText(book, 'it');
const pick = (choice: string): Action => ({ type: 'choose', choice });
const play = (choices: string[], memory?: GameMemory): GameState =>
  book.engine.replay({ seed: 1, ...(memory && { memory }) }, choices.map(pick));

const mapAt = (state: GameState) => mapOf(book, state, text, (number) => `Place ${number}`);
const labels = (state: GameState) => mapAt(state).nodes.map((node) => node.label);
const node = (state: GameState, label: string) =>
  mapAt(state).nodes.find((one) => one.label === label);

describe('the map', () => {
  it('holds the places of this game in the order they were reached, and marks the current', () => {
    const state = play(['in', 'back', 'in']);

    expect(labels(state)).toEqual(['«place.gate»', 'Place 2']);
    expect(mapAt(state).nodes.map((one) => [one.current, one.thisRun])).toEqual([
      [false, true],
      [true, true],
    ]);
  });

  it('draws the ways gone, once each, and counts those not taken', () => {
    const state = play(['in', 'back', 'in']);
    const map = mapAt(state);

    expect(map.edges).toEqual([
      { from: 0, to: 1, thisRun: true },
      { from: 1, to: 0, thisRun: true },
    ]);
    // At the gate: `climb` is shown locked, `whisper` is hidden and so is not there at all.
    expect(node(state, '«place.gate»')?.untaken).toBe(1);
    expect(node(state, 'Place 2')?.untaken).toBe(2);
  });

  it('keeps the places of earlier games apart from those of this one', () => {
    const first = play(['in', 'leave']);

    const state = play([], first.memory);
    const map = mapAt(state);

    expect(map.nodes.map((one) => [one.label, one.thisRun, one.current])).toEqual([
      ['«place.gate»', true, true],
      ['Place 2', false, false],
      ['«place.road»', false, false],
    ]);
    expect(map.edges.map((edge) => edge.thisRun)).toEqual([false, false]);
    // What an earlier game took is not veiled.
    expect(node(state, '«place.gate»')?.untaken).toBe(1);
  });

  it('lays the places out by how far they are from the first', () => {
    const state = play(['in', 'dig', 'on']);

    expect(mapAt(state).nodes.map((one) => [one.depth, one.lane])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
  });

  it('puts side by side the places equally far', () => {
    const first = play(['in', 'dig']);
    const state = play(['in', 'leave'], first.memory);

    expect(mapAt(state).nodes.map((one) => [one.depth, one.lane])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
    ]);
  });

  it('shows a game saved before ways were recorded, with its places and no way drawn', () => {
    const played = play(['in', 'dig']);
    const old = { ...played, passages: [], memory: { ...played.memory, passages: [] } };

    const map = mapAt(old);

    expect(map.nodes.map((one) => one.depth)).toEqual([0, 1, 2]);
    expect(map.edges).toEqual([]);
  });

  it('says nothing of ways not taken where it cannot know which were', () => {
    const played = play(['in']);
    // As a game begun before ways were recorded is read: two places seen, no way between them.
    const old = {
      ...played,
      passages: [],
      memory: { ...played.memory, passages: [], untraced: [...played.visited] },
    };
    expect(mapAt(played).nodes.map((one) => one.untaken)).not.toEqual([0, 0]);

    expect(mapAt(old).nodes.map((one) => one.untaken)).toEqual([0, 0]);

    // Places reached from now on are counted as usual.
    const on = book.engine.reduce(old, pick('dig'));
    expect(node(on, '«place.cellar»')?.untaken).toBe(1);
    expect(node(on, 'Place 2')?.untaken).toBe(0);
  });

  it.each<[string, string[]]>([
    ['at the start', []],
    ['after one step', ['in']],
    ['after an ending', ['in', 'leave']],
  ])('gives away nothing of the places not seen, %s', (_label, choices) => {
    const state = play(choices);
    const seen = new Set(state.visited);
    const given = JSON.stringify(mapAt(state));

    for (const name of names.filter((one) => !seen.has(one))) {
      expect(given).not.toContain(name);
    }
    expect(given).not.toContain('.svg');
    expect(given).not.toContain('text.');
    expect(given).not.toContain('choice.');
    expect(mapAt(state).nodes).toHaveLength(seen.size);
  });

  it('names a place the same way wherever it is told', () => {
    const state = play(['in', 'dig']);

    const named = (section: string) =>
      placeOf(book, section, state.memory.visited, text, (n) => `Place ${n}`);

    expect(named('yard')).toBe('Place 2');
    expect(named('cellar')).toBe('«place.cellar»');
  });
});

describe('what the reader has found', () => {
  const found = (state: GameState) => discoveriesOf(book, state.memory, text);

  it('is the endings reached and the secrets, with their names', () => {
    const state = play(['in', 'leave']);

    expect(found(state)).toEqual({
      endings: ['«ending.out»'],
      unfoundEndings: null,
      secrets: ['«secret.pearl»'],
      explored: 42,
    });
  });

  it('counts the endings still to find only where the story allows it', () => {
    const open = modules('maze', { ...story, revealsEndingCount: true }, { it: texts });
    const [telling] = loadCatalogue(open.stories, open.locales, {
      '../../../stories/maze/images/yard.svg': 'assets/yard.svg',
      '../../../stories/maze/images/cellar.svg': 'assets/cellar.svg',
    }).books;

    expect(discoveriesOf(telling as Book, play(['in', 'leave']).memory, text).unfoundEndings).toBe(
      1,
    );
  });

  it('says all is explored only when it is, and passes over names the story has dropped', () => {
    const memory = {
      ...play([]).memory,
      visited: [...names, 'gone'],
      endings: ['gone', 'out'],
      secrets: ['gone'],
    };

    expect(discoveriesOf(book, memory, text)).toMatchObject({
      endings: ['«ending.out»'],
      secrets: [],
      explored: 100,
    });
    expect(discoveriesOf(book, { ...memory, visited: names.slice(1) }, text).explored).toBe(85);
  });
});

describe('the map of a long book', () => {
  it('gives two hundred places a position each, without delay', () => {
    const count = 200;
    const sections = Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        `s${i}`,
        i === count - 1
          ? { type: 'ending', textKey: 'text', ending: 'out' }
          : {
              type: 'choices',
              textKey: 'text',
              choices: [to('on', `s${i + 1}`), to('round', `s${Math.floor(i / 2)}`)],
            },
      ]),
    );
    const long = { ...story, id: 'long', start: 's0', secrets: {}, sections };
    const found = modules('long', long, {
      it: {
        title: 't',
        text: 't',
        'ending.out': 'o',
        'ending.deep': 'd',
        'choice.on': 'on',
        'choice.round': 'round',
      },
    });
    const [book] = loadCatalogue(found.stories, found.locales).books;
    if (!book) {
      throw new Error('The long book does not load');
    }
    const state = book.engine.replay(
      { seed: 1 },
      Array.from({ length: count - 1 }, () => pick('on')),
    );

    const started = performance.now();
    const map = mapOf(book, state, bookText(book, 'it'), (number) => `Place ${number}`);

    expect(performance.now() - started).toBeLessThan(500);
    expect(map.nodes).toHaveLength(count);
    expect(new Set(map.nodes.map((one) => `${one.depth} ${one.lane}`)).size).toBe(count);
  });
});
