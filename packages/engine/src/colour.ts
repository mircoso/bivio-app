/** Contrast between two colours, as WCAG 2 measures it. */

/** The share of light of a channel of an sRGB colour, from 0 to 1. */
function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(colour: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) =>
    linear(Number.parseInt(colour.slice(at, at + 2), 16)),
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** From 1, no difference, to 21, black on white. Colours are written `#rrggbb`. */
export function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

/** The pairs of the colours of a theme that are read as text on one another. */
export const TEXT_PAIRS = [
  ['ink', 'paper'],
  ['ink', 'leaf'],
  ['soft', 'paper'],
  ['soft', 'leaf'],
  ['way', 'paper'],
  ['way', 'leaf'],
  ['mark', 'paper'],
  ['mark', 'leaf'],
  // The words of a button.
  ['paper', 'way'],
] as const;

/** The least contrast of a text, as the AA level of WCAG 2 asks. */
export const MIN_CONTRAST = 4.5;
