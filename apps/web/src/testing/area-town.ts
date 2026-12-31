/** The town of the end-to-end tests with its map drawn by areas, for the tests of the fog. */
import { loadCatalogue, type WholeCatalogue } from '../books/catalogue';
import italian from '../../e2e/books/town-walk/locales/it.json';
import story from '../../e2e/books/town-walk/story.json';

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const areas = [
  { id: 'centre', nameKey: 'area.centre', shape: rect(250, 0, 300, 600) },
  { id: 'ovens', nameKey: 'area.ovens', shape: rect(0, 0, 250, 300) },
  { id: 'gardens', nameKey: 'area.gardens', shape: rect(0, 300, 250, 300) },
  { id: 'rock', nameKey: 'area.rock', shape: rect(550, 0, 250, 300) },
  // A part with no name.
  { id: 'vaults', shape: rect(550, 300, 250, 300) },
];
const pages: Record<string, string[]> = {
  centre: ['square', 'notice', 'home'],
  ovens: ['bakery'],
  gardens: ['orchard'],
  rock: ['lane', 'tower'],
  vaults: ['cellar'],
};

export const AREA_NAMES = {
  'area.centre': 'Il centro',
  'area.ovens': 'La contrada dei fornai',
  'area.gardens': 'Gli orti',
  'area.rock': 'La rocca',
};

/** `ways` replaces those of the town. */
export function areaTownCatalogue(ways?: unknown[]): WholeCatalogue {
  const map = {
    ...story.map,
    ...(ways && { ways }),
    areas: areas.map((area) => ({ ...area, sections: pages[area.id] })),
  };
  return loadCatalogue(
    { '/stories/town-walk/story.json': { ...story, map } },
    { '/stories/town-walk/locales/it.json': { ...italian, ...AREA_NAMES } },
    { '/stories/town-walk/images/town.svg': 'assets/img/town.svg' },
  );
}
