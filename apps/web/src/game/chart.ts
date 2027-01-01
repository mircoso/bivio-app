/**
 * The geographic map of a game as a panel can draw and list it: what the engine says may be shown,
 * with the words of the book. No id of the story is in it.
 */
import {
  chartOf,
  textValues,
  type ChartArea,
  type ChartPoint,
  type ChartWay,
  type GameState,
} from '@bivio/engine';
import type { Book, BookText } from '../books/catalogue';

export interface ChartPlace extends Omit<ChartPoint, 'nameKey'> {
  name: string;
}

export interface ChartRoute extends Omit<ChartWay, 'ends'> {
  /** Positions in the list of places. */
  from: number;
  to: number;
}

export interface ChartRegion extends Omit<ChartArea, 'nameKey'> {
  name?: string;
}

export interface ChartData {
  /** The picture the book draws itself on; no address when the build has not found it. */
  image: { address: string | undefined; alt: string; width: number; height: number };
  places: ChartPlace[];
  routes: ChartRoute[];
  /** The uncovered parts of a map drawn by areas: all the rest of the picture is covered. */
  areas?: ChartRegion[];
}

/** Null for a book with no map of its own. */
export function chartData(book: Book, state: GameState, text: BookText): ChartData | null {
  const chart = chartOf(book.story, state);
  if (!chart) {
    return null;
  }
  const { src, altKey, width, height } = chart.image;
  const values = textValues(book.story, state, text);
  return {
    image: { address: book.images.get(src), alt: text(altKey, values), width, height },
    places: chart.points.map(({ nameKey, ...point }) => ({
      name: text(nameKey, values),
      ...point,
    })),
    routes: chart.ways.map(({ ends: [from, to], ...way }) => ({ from, to, ...way })),
    ...(chart.areas && {
      areas: chart.areas.map(({ nameKey, ...area }) => ({
        ...(nameKey !== undefined && { name: text(nameKey, values) }),
        ...area,
      })),
    }),
  };
}
