/** The shapes of a map, in the units of its picture. */

export type Corner = [x: number, y: number];
export type Shape = Corner[] | { x: number; y: number; width: number; height: number };

export function cornersOf(shape: Shape): Corner[] {
  if (Array.isArray(shape)) {
    return shape.map(([x, y]) => [x, y]);
  }
  const { x, y, width, height } = shape;
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
}

/** Each side of a closed shape, as the two corners it joins. */
const sides = (corners: readonly Corner[]) =>
  corners.map((from, i): [Corner, Corner] => [from, corners[(i + 1) % corners.length] as Corner]);

export const surfaceOf = (corners: readonly Corner[]) =>
  Math.abs(sides(corners).reduce((sum, [[x1, y1], [x2, y2]]) => sum + (x1 * y2 - x2 * y1), 0)) / 2;

/** How far from a side a point still counts as on it: less than can be seen. */
const ON_A_SIDE = 0.5;

function onSide([x1, y1]: Corner, [x2, y2]: Corner, x: number, y: number): boolean {
  const [dx, dy] = [x2 - x1, y2 - y1];
  const length = dx * dx + dy * dy;
  const along =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length));
  return Math.hypot(x - x1 - along * dx, y - y1 - along * dy) <= ON_A_SIDE;
}

/** Whether a point is within a shape, its sides included. */
export function inside(corners: readonly Corner[], x: number, y: number): boolean {
  let within = false;
  for (const [from, to] of sides(corners)) {
    if (onSide(from, to, x, y)) {
      return true;
    }
    const [[x1, y1], [x2, y2]] = [from, to];
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) {
      within = !within;
    }
  }
  return within;
}
