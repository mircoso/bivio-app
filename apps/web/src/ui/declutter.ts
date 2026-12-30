/** Which of the names drawn over a map can be shown without one covering another. */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlap = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * For each box, whether it is shown: they are taken in the order given, and one that would cover a
 * box already shown is left out.
 */
export function uncovered(boxes: readonly Box[], order: readonly number[]): boolean[] {
  const shown: Box[] = [];
  const visible = boxes.map(() => false);
  for (const index of order) {
    const box = boxes[index];
    if (box && !shown.some((other) => overlap(box, other))) {
      shown.push(box);
      visible[index] = true;
    }
  }
  return visible;
}
