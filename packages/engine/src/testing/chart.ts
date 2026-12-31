/** A small invented town with a map, for the tests of the geographic map. */
import { choice, choices, ending, rawStory } from './story';

export const point = (id: string, x: number, y: number, sections: string[] = [id]) => ({
  id,
  nameKey: `point.${id}`,
  x,
  y,
  sections,
});

export const chartImage = { src: 'images/town.svg', altKey: 'map.alt', width: 800, height: 600 };

/**
 * From the square: to the mill and back, to the tower over the bridge (a page between the two), or
 * to the cellar. The bridge is found down on `washed`, a page of the square.
 */
export function town(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return rawStory(
    {
      start: choices([
        choice('mill', 'mill'),
        choice('bridge', 'bridge'),
        choice('wash', 'washed'),
        choice('cellar', 'cellar'),
        choice('home', 'home'),
      ]),
      mill: choices([choice('back', 'start')]),
      bridge: choices([choice('on', 'tower')]),
      tower: choices([choice('back', 'start')]),
      washed: choices([choice('back', 'start')]),
      cellar: choices([choice('out', 'start')]),
      home: ending('victory'),
    },
    {
      map: {
        image: chartImage,
        points: [
          point('square', 400, 300, ['start', 'washed']),
          point('mill', 100, 100),
          point('tower', 700, 100),
          point('cellar', 400, 550),
        ],
        ways: [
          { between: ['square', 'mill'] },
          { between: ['square', 'tower'], closed: { seenIn: ['washed'] } },
          { between: ['square', 'cellar'] },
          { between: ['mill', 'tower'] },
        ],
      },
      ...overrides,
    },
  );
}

/**
 * The town split in four areas, one for each place: `bridge`, a page between two places, is part of
 * the area of the tower. The ways from the square stay within the areas of their two ends.
 */
export const townAreas = [
  {
    id: 'green',
    nameKey: 'area.green',
    shape: { x: 250, y: 0, width: 300, height: 400 },
    sections: ['start', 'washed', 'home'],
  },
  {
    id: 'west',
    nameKey: 'area.west',
    shape: { x: 0, y: 0, width: 250, height: 400 },
    sections: ['mill'],
  },
  {
    id: 'east',
    shape: [
      [550, 0],
      [800, 0],
      [800, 400],
      [550, 400],
    ],
    sections: ['bridge', 'tower'],
  },
  {
    id: 'south',
    nameKey: 'area.south',
    shape: { x: 250, y: 400, width: 300, height: 200 },
    sections: ['cellar'],
  },
];

/** The town drawn by areas, without the way from the mill to the tower, which crosses the square. */
export function areaTown(
  change: Record<string, unknown> = {},
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const { map, ...document } = town(overrides) as { map: { ways: { between: string[] }[] } };
  return {
    ...document,
    map: {
      ...map,
      ways: map.ways.filter(({ between }) => between.join(' ') !== 'mill tower'),
      areas: townAreas,
      ...change,
    },
  };
}
