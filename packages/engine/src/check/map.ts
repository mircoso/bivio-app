/** The geographic map of a book: what the format does not already ask of it. */
import { stretchesOf } from '../places';
import type { Condition, Story } from '../schema';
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

  return [...findings, ...ambiguousWays(story, placeOf, pairs)];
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
