/**
 * The veil over a map drawn by areas. It covers the whole picture but for the areas uncovered,
 * the only ones it knows of: nothing here says where the others are, or that there are any.
 */
import { useId } from 'react';
import type { ChartRegion } from '../game/chart';

/** The edge of an uncovered area is soft: how far it fades, as a part of the longer side. */
const SOFTNESS = 1 / 220;
/** The lines of the mist, apart, as a part of the longer side. */
const MIST_STEP = 1 / 60;

export const cornerList = (corners: ChartRegion['corners']) =>
  corners.map(([x, y]) => `${x},${y}`).join(' ');

export interface FogProps {
  width: number;
  height: number;
  areas: ChartRegion[];
}

export function Fog({ width, height, areas }: FogProps) {
  // Used inside `url()`: what React makes may hold characters that cannot be.
  const id = useId().replace(/[^\w-]/g, '');
  const [soft, mist, veil] = [`soft-${id}`, `mist-${id}`, `veil-${id}`];
  const side = Math.max(width, height);
  const blur = side * SOFTNESS;
  const earlier = areas.filter((area) => !area.thisRun);
  const whole = { x: 0, y: 0, width, height };
  const shapes = (some: ChartRegion[]) =>
    some.map(({ corners }, index) => <polygon key={index} points={cornerList(corners)} />);

  return (
    <svg
      className="chart-fog"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      focusable="false"
    >
      <defs>
        <filter
          id={soft}
          filterUnits="userSpaceOnUse"
          x={-3 * blur}
          y={-3 * blur}
          width={width + 6 * blur}
          height={height + 6 * blur}
        >
          <feGaussianBlur stdDeviation={blur} />
        </filter>
        <pattern
          id={mist}
          className="chart-mist"
          patternUnits="userSpaceOnUse"
          width={side * MIST_STEP}
          height={side * MIST_STEP}
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2={side * MIST_STEP} />
        </pattern>
        {/* White is veiled, black is clear, grey lets the picture through faintly. Each shade is
            softened as one shape, so that no seam shows between two areas side by side. */}
        <mask id={veil} maskUnits="userSpaceOnUse" {...whole}>
          <rect {...whole} fill="#fff" />
          <g data-veil="earlier" fill="#b0b0b0" filter={`url(#${soft})`}>
            {shapes(earlier)}
          </g>
          <g data-veil="none" fill="#000" filter={`url(#${soft})`}>
            {shapes(areas.filter((area) => area.thisRun))}
          </g>
        </mask>
      </defs>
      <g mask={`url(#${veil})`}>
        <rect {...whole} className="chart-veil" />
        <rect {...whole} fill={`url(#${mist})`} />
      </g>
      {earlier.map(({ corners }, index) => (
        <polygon key={index} className="chart-outline" points={cornerList(corners)} />
      ))}
      {/* Fades away over what has just been uncovered. */}
      {areas
        .filter((area) => area.fresh)
        .map(({ corners }, index) => (
          <polygon
            key={index}
            className="chart-fresh"
            points={cornerList(corners)}
            filter={`url(#${soft})`}
          />
        ))}
    </svg>
  );
}
