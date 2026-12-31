/** The geographic map of a book: what the format does not already ask of it. */
import { cornersOf, inside, surfaceOf, type Corner } from '../geometry';
import { stretchesOf } from '../places';
import type { Condition, MapDefinition, Story } from '../schema';
import { finding, type CheckFinding } from './findings';
import type { PictureSize } from './images';
import { exitsOf } from './walk';

/** Where a condition asks for a first visit, which is about a page and not about a map. */
function firstVisits(condition: Condition, path: string): string[] {
  switch (condition.type) {
    case 'firstVisit':
    case 'firstVisitEver':
      return [path];
    case 'not':
      return firstVisits(condition.condition, `${path}.condition`);
    case 'all':
    case 'any':
      return condition.of.flatMap((inner, i) => firstVisits(inner, `${path}.of.${i}`));
    default:
      return [];
  }
}

export function mapFindings(story: Story): CheckFinding[] {
  const { map } = story;
  if (!map) {
    return [];
  }
  const findings: CheckFinding[] = [];
  const placeOf = new Map<string, string>();
  const { width, height } = map.image;

  map.points.forEach((point, i) => {
    const { x, y } = point;
    if (x < 0 || y < 0 || x > width || y > height) {
      findings.push(
        finding('point-outside-map', `map.points.${i}`, {
          x: String(x),
          y: String(y),
          width: String(width),
          height: String(height),
        }),
      );
    }
    point.sections.forEach((section, j) => {
      const other = placeOf.get(section);
      if (other === undefined) {
        placeOf.set(section, point.id);
      } else {
        const details = { section, point: other };
        findings.push(finding('section-in-two-points', `map.points.${i}.sections.${j}`, details));
      }
    });
  });

  const pairs = new Set<string>();
  map.ways.forEach(({ between: [a, b], closed }, i) => {
    const pair = [a, b].sort().join(' ');
    if (a === b) {
      findings.push(finding('way-to-itself', `map.ways.${i}`, { point: a }));
    } else if (pairs.has(pair)) {
      findings.push(finding('duplicate-way', `map.ways.${i}`, { from: a, to: b }));
    }
    pairs.add(pair);
    if (closed?.while) {
      findings.push(
        ...firstVisits(closed.while, `map.ways.${i}.closed.while`).map((path) =>
          finding('first-visit-in-map', path),
        ),
      );
    }
  });

  return [
    ...findings,
    ...areaFindings(map),
    ...pathFindings(map),
    ...ambiguousWays(story, placeOf, pairs),
  ];
}

/** An area of a map, with its corners worked out. */
const areasOf = (map: MapDefinition) =>
  (map.areas ?? []).map(({ id, shape, sections }) => ({
    id,
    sections,
    corners: cornersOf(shape),
  }));
type Area = ReturnType<typeof areasOf>[number];

/** How much of the smaller of two areas the other may cover: walls drawn twice, not rooms. */
const OVERLAP_MARGIN = 0.05;
/** How finely two areas are compared, along each side of the box they might share. */
const OVERLAP_GRID = 100;

/** How much of two shapes is in both, in square units: counted on a grid. */
function sharedSurface(one: readonly Corner[], other: readonly Corner[]): number {
  const box = (corners: readonly Corner[], axis: 0 | 1) => {
    const values = corners.map((corner) => corner[axis]);
    return [Math.min(...values), Math.max(...values)] as const;
  };
  const [left, right, top, bottom] = [0, 1].flatMap((axis) => {
    const [[a, b], [c, d]] = [box(one, axis as 0 | 1), box(other, axis as 0 | 1)];
    return [Math.max(a, c), Math.min(b, d)];
  }) as [number, number, number, number];
  if (right <= left || bottom <= top) {
    return 0;
  }
  const [across, down] = [(right - left) / OVERLAP_GRID, (bottom - top) / OVERLAP_GRID];
  let cells = 0;
  for (let i = 0; i < OVERLAP_GRID; i += 1) {
    for (let j = 0; j < OVERLAP_GRID; j += 1) {
      const [x, y] = [left + (i + 0.5) * across, top + (j + 0.5) * down];
      cells += inside(one, x, y) && inside(other, x, y) ? 1 : 0;
    }
  }
  return cells * across * down;
}

/** Shapes, pages and places of the areas. */
function areaFindings(map: MapDefinition): CheckFinding[] {
  const areas = areasOf(map);
  if (areas.length === 0) {
    return [];
  }
  const findings: CheckFinding[] = [];
  const { width, height } = map.image;
  const areaOf = new Map<string, Area>();

  areas.forEach((area, i) => {
    if (area.corners.some(([x, y]) => x < 0 || y < 0 || x > width || y > height)) {
      const details = { area: area.id, width: String(width), height: String(height) };
      findings.push(finding('area-outside-map', `map.areas.${i}.shape`, details));
    }
    area.sections.forEach((section, j) => {
      const other = areaOf.get(section);
      if (other === undefined) {
        areaOf.set(section, area);
      } else {
        const details = { section, area: other.id };
        findings.push(finding('section-in-two-areas', `map.areas.${i}.sections.${j}`, details));
      }
    });
    areas.slice(0, i).forEach((other) => {
      const smaller = Math.min(surfaceOf(area.corners), surfaceOf(other.corners));
      const part = sharedSurface(area.corners, other.corners) / smaller;
      if (part > OVERLAP_MARGIN) {
        const details = {
          area: area.id,
          other: other.id,
          percent: String(Math.round(part * 100)),
        };
        findings.push(finding('areas-overlap', `map.areas.${i}`, details));
      }
    });
  });

  // A place is shown only where the picture is uncovered: every page that is the place has to
  // uncover an area that holds it.
  map.points.forEach(({ x, y, sections }, i) => {
    if (!areas.some(({ corners }) => inside(corners, x, y))) {
      const details = { x: String(x), y: String(y) };
      findings.push(finding('point-outside-areas', `map.points.${i}`, details));
      return;
    }
    sections.forEach((section, j) => {
      const area = areaOf.get(section);
      if (!area || !inside(area.corners, x, y)) {
        const path = `map.points.${i}.sections.${j}`;
        findings.push(finding('point-not-uncovered', path, { section }));
      }
    });
  });
  return findings;
}

/** How finely the drawing of a way is followed, as a part of the longer side of the picture. */
const PATH_STEP = 1 / 300;

/** The points a way goes through are in the picture and, on a map with areas, where they show. */
function pathFindings(map: MapDefinition): CheckFinding[] {
  const { width, height } = map.image;
  const areas = areasOf(map);
  const places = new Map(map.points.map((point) => [point.id, point]));
  return map.ways.flatMap(({ between, via = [] }, i): CheckFinding[] => {
    const outside = via.flatMap(([x, y], j) =>
      x < 0 || y < 0 || x > width || y > height
        ? [
            finding('way-outside-map', `map.ways.${i}.via.${j}`, {
              x: String(x),
              y: String(y),
              width: String(width),
              height: String(height),
            }),
          ]
        : [],
    );
    const [from, to] = between.map((name) => places.get(name));
    if (areas.length === 0 || outside.length > 0 || !from || !to) {
      return outside;
    }
    // The areas the reader has uncovered for certain once they have been in both places.
    const theirs = areas.filter(({ corners, sections }) =>
      [from, to].some(
        (place) =>
          inside(corners, place.x, place.y) &&
          place.sections.some((section) => sections.includes(section)),
      ),
    );
    const path: Corner[] = [[from.x, from.y], ...via, [to.x, to.y]];
    const step = Math.max(width, height) * PATH_STEP;
    const hidden = path.slice(1).some(([x2, y2], j) => {
      const [x1, y1] = path[j] as Corner;
      const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / step);
      return Array.from({ length: steps + 1 }, (_, k) => k / Math.max(1, steps)).some(
        (part) =>
          !theirs.some(({ corners }) =>
            inside(corners, x1 + (x2 - x1) * part, y1 + (y2 - y1) * part),
          ),
      );
    });
    const details = { from: from.id, to: to.id };
    return hidden ? [finding('way-leaves-areas', `map.ways.${i}`, details)] : [];
  });
}

/**
 * The areas no game can uncover: none of their pages is ever entered. `unentered` are the pages
 * found to be so.
 */
export function hiddenAreaFindings(story: Story, unentered: ReadonlySet<string>): CheckFinding[] {
  return (story.map?.areas ?? []).flatMap(({ id, sections }, i) =>
    sections.every((section) => unentered.has(section))
      ? [finding('area-never-discovered', `map.areas.${i}`, { area: id })]
      : [],
  );
}

/**
 * How far the proportions of the picture may be from those of the map before places are set
 * visibly aside: more than a rounded measure.
 */
const PROPORTION_TOLERANCE = 0.01;

/**
 * The places are given in the measures of the map: the picture, drawn in its room, has to have the
 * same proportions, whatever its own size.
 */
export function mapPictureFindings(
  story: Story,
  sizes: Readonly<Record<string, PictureSize | null>>,
): CheckFinding[] {
  const image = story.map?.image;
  const size = image && Object.hasOwn(sizes, image.src) ? sizes[image.src] : undefined;
  if (!image || size === undefined) {
    return [];
  }
  if (size === null) {
    return [finding('map-picture-unmeasured', 'map.image.src', { file: image.src })];
  }
  const ratio = (size.width / size.height) * (image.height / image.width);
  return Math.abs(ratio - 1) > PROPORTION_TOLERANCE
    ? [
        finding('map-picture-proportions', 'map.image', {
          file: image.src,
          width: String(image.width),
          height: String(image.height),
          pictureWidth: String(size.width),
          pictureHeight: String(size.height),
        }),
      ]
    : [];
}

/** Pages shared by ways, through which the map could not tell which way the reader has gone. */
function ambiguousWays(
  story: Story,
  placeOf: ReadonlyMap<string, string>,
  pairs: ReadonlySet<string>,
): CheckFinding[] {
  const sections = Object.keys(story.sections);
  const exits = Object.entries(story.sections).flatMap(([from, section]) =>
    exitsOf(from, section).map(({ path, to }) => [from, path, to] as const),
  );
  return stretchesOf(exits, placeOf)
    .filter(({ from, to }) => {
      const touching = new Set([...from, ...to]);
      const declared = [...from].some((a) =>
        [...to].some((b) => pairs.has([a, b].sort().join(' '))),
      );
      // Entered from two places and leading to two, a page may have been turned back from at
      // each: the same two ways in and out as if it had been crossed.
      return from.size > 1 && (to.size > 1 || touching.size > 2) && declared;
    })
    .map(({ sections: among }) => {
      const first = sections.find((name) => among.includes(name)) as string;
      return finding('ambiguous-way', `sections.${first}`);
    });
}
