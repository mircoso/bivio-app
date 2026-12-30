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
