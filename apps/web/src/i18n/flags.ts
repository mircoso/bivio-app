/**
 * Small flags drawn as shapes: Windows has no flag emoji. A flag stands for a language only loosely,
 * so it only ever adorns its name. A language without one here shows its code instead.
 */

export interface Shape {
  d: string;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface Flag {
  viewBox: string;
  shapes: readonly Shape[];
}

const box = (x: number, y: number, width: number, height: number, fill: string): Shape => ({
  d: `M${x} ${y}h${width}v${height}h${-width}z`,
  fill,
});

const upright = (first: string, second: string, third: string): Flag => ({
  viewBox: '0 0 3 2',
  shapes: [box(0, 0, 1, 2, first), box(1, 0, 1, 2, second), box(2, 0, 1, 2, third)],
});

const line = (d: string, stroke: string, strokeWidth: number): Shape => ({
  d,
  fill: 'none',
  stroke,
  strokeWidth,
});

/** A five-pointed star standing upright. */
function star(x: number, y: number, radius: number): Shape {
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = (index * Math.PI) / 5 - Math.PI / 2;
    const reach = index % 2 === 0 ? radius : radius * 0.382;
    return [x + reach * Math.cos(angle), y + reach * Math.sin(angle)]
      .map((value) => value.toFixed(2))
      .join(' ');
  });
  return { d: `M${points.join('L')}z`, fill: '#ffde00' };
}

const DIAGONALS = 'M0 0L60 40M60 0L0 40';
const CROSS = 'M30 0V40M0 20H60';

const FLAGS = new Map<string, Flag>([
  [
    'de',
    {
      viewBox: '0 0 3 2',
      shapes: [
        box(0, 0, 3, 2, '#ffce00'),
        box(0, 0, 3, 1.34, '#dd0000'),
        box(0, 0, 3, 0.67, '#000000'),
      ],
    },
  ],
  [
    'en',
    {
      viewBox: '0 0 60 40',
      shapes: [
        box(0, 0, 60, 40, '#012169'),
        line(DIAGONALS, '#ffffff', 8),
        line(DIAGONALS, '#c8102e', 3),
        line(CROSS, '#ffffff', 13),
        line(CROSS, '#c8102e', 8),
      ],
    },
  ],
  [
    'es',
    { viewBox: '0 0 3 2', shapes: [box(0, 0, 3, 2, '#aa151b'), box(0, 0.5, 3, 1, '#f1bf00')] },
  ],
  ['fr', upright('#0055a4', '#ffffff', '#ef4135')],
  ['it', upright('#009246', '#ffffff', '#ce2b37')],
  [
    'zh',
    {
      viewBox: '0 0 30 20',
      shapes: [
        box(0, 0, 30, 20, '#de2910'),
        star(5, 5, 3),
        star(10, 2, 1),
        star(12, 4, 1),
        star(12, 7, 1),
        star(10, 9, 1),
      ],
    },
  ],
]);

/** Where the traditional script is read, the flag above would be the wrong one. */
const TRADITIONAL = /^zh-(hant|tw|hk|mo)\b/i;

export function flagOf(language: string): Flag | null {
  if (TRADITIONAL.test(language)) {
    return null;
  }
  return FLAGS.get((language.split('-')[0] as string).toLowerCase()) ?? null;
}
