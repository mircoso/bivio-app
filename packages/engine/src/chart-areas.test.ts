/** A map drawn by areas: what is uncovered of it, and nothing of the rest. */
import { describe, expect, it } from 'vitest';
import { chartOf, type Chart } from './chart';
import { createEngine } from './engine';
import { emptyMemory, rememberRun } from './memory';
import { parseStory } from './parse';
import type { GameMemory } from './state';
import { areaTown, point, town, townAreas } from './testing/chart';

function game(document: Record<string, unknown>, moves: string, memory?: GameMemory) {
  const story = parseStory(document);
  const engine = createEngine(story);
  let state = engine.start(memory ? { seed: 1, memory } : { seed: 1 });
  for (const move of moves.split(' ').filter(Boolean)) {
    state = engine.reduce(state, { type: 'choose', choice: move });
  }
  return { story, state, chart: chartOf(story, state) as Chart };
}

/** Each area uncovered, as its first corner and what is said of it. */
const uncovered = (chart: Chart) =>
  (chart.areas ?? []).map(
    ({ nameKey, corners: [first], thisRun, fresh }) =>
      `${nameKey ?? String(first)}${thisRun ? '' : ' earlier'}${fresh ? ' new' : ''}`,
  );

describe('the areas of a map', () => {
  it('are not there for a map that declares none', () => {
    expect(game(town(), 'mill').chart).not.toHaveProperty('areas');
  });

  it('are uncovered by the page the game begins on, and no other', () => {
    const { chart } = game(areaTown(), '');

    expect(chart.areas).toEqual([
      {
        nameKey: 'area.green',
        corners: [
          [250, 0],
          [550, 0],
          [550, 400],
          [250, 400],
        ],
        thisRun: true,
        fresh: true,
      },
    ]);
  });

  it('are uncovered one at a time, in the order the reader comes to them', () => {
    expect(uncovered(game(areaTown(), 'mill').chart)).toEqual(['area.green', 'area.west new']);
    expect(uncovered(game(areaTown(), 'mill back').chart)).toEqual(['area.green', 'area.west']);
    // A page between two places uncovers its area too.
    expect(uncovered(game(areaTown(), 'mill back bridge').chart)).toEqual([
      'area.green',
      'area.west',
      '550,0 new',
    ]);
  });

  it('known from earlier games are told apart', () => {
    const first = game(areaTown(), 'mill back cellar out');
    const memory = rememberRun(emptyMemory('sample'), first.state);

    expect(uncovered(game(areaTown(), '', memory).chart)).toEqual([
      'area.green new',
      'area.west earlier',
      'area.south earlier',
    ]);
    expect(uncovered(game(areaTown(), 'cellar', memory).chart)).toEqual([
      'area.green',
      'area.south new',
      'area.west earlier',
    ]);
  });

  it('hold nothing of those still covered', () => {
    const { chart } = game(areaTown(), 'mill back');
    const text = JSON.stringify(chart);

    for (const unseen of [
      'area.south',
      '[550,600]',
      '"y":550',
      'point.cellar',
      'point.tower',
      '[800,0]',
      '"x":700',
    ]) {
      expect(text).not.toContain(unseen);
    }
  });

  it('keep out a place that none of those uncovered holds, and its ways', () => {
    // The mill is left out of every area: its place cannot be shown on a covered picture.
    const areas = townAreas.filter(({ id }) => id !== 'west');
    const { chart } = game(areaTown({ areas }), 'mill back');

    expect(chart.points.map(({ nameKey }) => nameKey)).toEqual(['point.square']);
    expect(chart.ways).toEqual([]);
  });

  it('keep a place on the very edge of an uncovered area', () => {
    const points = (town().map as { points: ReturnType<typeof point>[] }).points.map((one) =>
      one.id === 'mill' ? point('mill', 250, 400) : one,
    );
    const { chart } = game(areaTown({ points }), 'mill');

    expect(chart.points.map(({ nameKey }) => nameKey)).toContain('point.mill');
  });
});

describe('a way drawn through points of its own', () => {
  const ways = [
    {
      between: ['square', 'mill'],
      via: [
        [300, 200],
        [200, 200],
      ],
    },
    // Written from the tower: drawn from the square, the earlier of the two in the chart.
    {
      between: ['tower', 'square'],
      via: [
        [600, 100],
        [500, 250],
      ],
    },
  ];

  it('goes through them from the first of its two places to the second', () => {
    const { chart } = game(areaTown({ ways }), 'mill back bridge on');

    expect(chart.ways.map(({ via }) => via)).toEqual([
      [
        [300, 200],
        [200, 200],
      ],
      [
        [500, 250],
        [600, 100],
      ],
    ]);
  });

  it('says nothing of the points of a way not gone', () => {
    const { chart } = game(areaTown({ ways }), 'mill back');

    expect(chart.ways).toHaveLength(1);
    expect(JSON.stringify(chart)).not.toContain('500,250');
  });
});

describe('the format of areas and of the points of a way', () => {
  const refused = (change: Record<string, unknown>) => () => parseStory(areaTown(change));
  const [green] = townAreas;

  it('accepts a polygon and a rectangle', () => {
    expect(() => parseStory(areaTown())).not.toThrow();
  });

  it.each([
    ['no areas in the list', []],
    [
      'a polygon of two corners',
      [
        {
          ...green,
          shape: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
    ],
    [
      'a polygon with no surface',
      [
        {
          ...green,
          shape: [
            [0, 0],
            [1, 1],
            [2, 2],
          ],
        },
      ],
    ],
    ['a rectangle with no width', [{ ...green, shape: { x: 0, y: 0, width: 0, height: 5 } }]],
    ['an area no page uncovers', [{ ...green, sections: [] }]],
    ['an unknown member', [{ ...green, colour: 'red' }]],
  ])('refuses %s', (_label, areas) => {
    expect(refused({ areas })).toThrow();
  });

  it.each([
    ['two areas of one name', [green, green]],
    ['a page that does not exist', [{ ...green, sections: ['attic'] }]],
  ])('refuses %s', (_label, areas) => {
    expect(refused({ areas })).toThrow();
  });

  it('refuses a way through no point at all', () => {
    expect(refused({ ways: [{ between: ['square', 'mill'], via: [] }] })).toThrow();
  });
});
