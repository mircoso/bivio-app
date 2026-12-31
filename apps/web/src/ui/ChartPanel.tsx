/**
 * The map a book draws of itself: its picture, the places the reader has been to and the ways
 * between them, and a list that says the same. Where the picture is drawn by areas, those not yet
 * uncovered are veiled. It is given nothing else of the book.
 */
import { inside } from '@bivio/engine';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type SVGProps,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import type { ChartData, ChartPlace, ChartRegion, ChartRoute } from '../game/chart';
import { uncovered } from './declutter';
import { cornerList, Fog } from './Fog';
import { Panel } from './Panel';
import { OWN, useOwnWords } from './own-words';
import { useBookWords } from './words';

/** How the shortcut tells this map from the other panels. */
const PANEL_NAME = 'map';
/** The width of the picture, as a part of the room for it. */
const ZOOMS = [100, 150, 200, 300];
/**
 * A plan drawn by areas narrower than this many times its letters has room for few names only:
 * those of where the reader is and of the places next to it.
 */
const FEW_NAMES_UNDER = 21;
/** What holds the buttons and a drawing that fills the room under them. */
const STAGE = { className: 'chart-stage' };

/** Whose name is kept first where two would cover each other. */
const rank = (place: ChartPlace) =>
  place.here === 'at' ? 0 : place.here === 'from' ? 1 : place.thisRun ? 2 : 3;

type Point = readonly [x: number, y: number];

/** Where a way is drawn: from one place to the other, through its points when it has any. */
const drawn = (from: ChartPlace, to: ChartPlace, via: ChartRoute['via'] = []): Point[] => [
  [from.x, from.y],
  ...via,
  [to.x, to.y],
];

/** A way as it is drawn: a single line, or one through its points. */
function WayLine({ through, ...style }: { through: Point[] } & SVGProps<SVGElement>) {
  const [start, end] = through;
  if (through.length > 2 || !start || !end) {
    return <polyline {...(style as SVGProps<SVGPolylineElement>)} points={through.join(' ')} />;
  }
  const ends = { x1: start[0], y1: start[1], x2: end[0], y2: end[1] };
  return <line {...(style as SVGProps<SVGLineElement>)} {...ends} />;
}

/** The point half way along a line made of straight parts. */
function halfWay(path: readonly Point[]): Point {
  const parts = path.slice(1).map((end, i) => {
    const start = path[i] as Point;
    return { start, end, length: Math.hypot(end[0] - start[0], end[1] - start[1]) };
  });
  let left = parts.reduce((sum, part) => sum + part.length, 0) / 2;
  for (const { start, end, length } of parts) {
    if (left <= length) {
      const along = length === 0 ? 0 : left / length;
      return [start[0] + (end[0] - start[0]) * along, start[1] + (end[1] - start[1]) * along];
    }
    left -= length;
  }
  return path[0] as Point;
}

/** Where the name of an area goes: in the middle of its upper side. */
function top({ corners }: ChartRegion): Point {
  const highest = Math.min(...corners.map(([, y]) => y));
  const across = corners.filter(([, y]) => y === highest).map(([x]) => x);
  return [(Math.min(...across) + Math.max(...across)) / 2, highest];
}

/** The places where the reader is, or set out from, and those a way joins to them. */
function nearby(places: readonly ChartPlace[], routes: readonly ChartRoute[]): Set<number> {
  const at = new Set(places.flatMap((place, index) => (place.here ? [index] : [])));
  const joined = routes.flatMap(({ from, to }) => (at.has(from) || at.has(to) ? [from, to] : []));
  return new Set([...at, ...joined]);
}

/**
 * Hides the names that would cover one more telling; the list beside the map has them all. The
 * names of the areas give way to those of the places and to their dots. A small plan drawn by areas
 * names only the places near the reader. Run again whenever the map changes size.
 */
function declutter(
  canvas: HTMLElement,
  places: readonly ChartPlace[],
  near: ReadonlySet<number> | undefined,
) {
  const names = [...canvas.querySelectorAll<HTMLElement>('.chart-name')];
  const letters = parseFloat(getComputedStyle(canvas).fontSize) || 16;
  const few =
    near !== undefined && canvas.clientWidth > 0 && canvas.clientWidth < FEW_NAMES_UNDER * letters;
  const order = names
    .map((_, index) => index)
    .filter((index) => !few || near.has(index))
    .sort((a, b) => rank(places[a] as ChartPlace) - rank(places[b] as ChartPlace) || a - b);
  const boxes = names.map((name) => name.getBoundingClientRect());
  // What is not in the order is not shown.
  const shown = uncovered(boxes, order);
  shown.forEach((visible, index) => {
    names[index]?.toggleAttribute('data-covered', !visible);
  });

  const areas = [...canvas.querySelectorAll<HTMLElement>('.chart-area-name')];
  const taken = [
    ...[...canvas.querySelectorAll('.chart-dot')].map((dot) => dot.getBoundingClientRect()),
    ...boxes.filter((_, index) => shown[index]),
  ];
  const all = [...taken, ...areas.map((area) => area.getBoundingClientRect())];
  // What is there already comes first, whatever it covers of itself.
  uncovered(
    all,
    all.map((_, index) => index),
  )
    .slice(taken.length)
    .forEach((visible, index) => areas[index]?.toggleAttribute('data-covered', few || !visible));
}

/**
 * How large the picture is drawn. The size of a plan that uncovers itself is left to the style,
 * which fits it whole in the room there is: it is told the shape of the picture and the zoom.
 */
function size(image: { width: number; height: number }, zoom: number, whole: boolean) {
  const enlarged = ZOOMS[zoom] as number;
  return whole
    ? ({ '--ratio': image.width / image.height, '--zoom': enlarged / 100 } as CSSProperties)
    : { inlineSize: `${enlarged}%` };
}

export interface ChartPanelProps {
  data: ChartData;
  text: BookText;
  /** Only the drawing and the way to close it: no tools and no legend. */
  simple?: boolean;
  onClose: () => void;
}

export function ChartPanel({ data, text, simple, onClose }: ChartPanelProps) {
  const { t } = useTranslation();
  const { marks } = useBookWords(text);
  const own = useOwnWords(text);
  const [asList, setAsList] = useState(false);
  const [zoom, setZoom] = useState(0);
  const here = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const thisId = useId();
  const earlierId = useId();
  const waysId = useId();
  const areasId = useId();
  // Used inside `url()`: what React makes may hold characters that cannot be.
  const clipId = `ways-${useId().replace(/[^\w-]/g, '')}`;
  const { image, places, routes, areas } = data;
  const across = (x: number) => (x / image.width) * 100;
  const down = (y: number) => (y / image.height) * 100;
  const position = (x: number, y: number) => ({
    insetInlineStart: `${across(x)}%`,
    insetBlockStart: `${down(y)}%`,
  });
  const lines = routes.flatMap((route) => {
    const [from, to] = [places[route.from], places[route.to]];
    return from && to ? [{ route, path: drawn(from, to, route.via) }] : [];
  });
  const named = areas?.filter((area) => area.name !== undefined) ?? [];

  const centre = () => {
    const place = here.current;
    // The drawing of a plan that uncovers itself: the box that scrolls it.
    const plan = place?.closest('.chart[data-areas]');
    if (place && plan) {
      // Only the drawing is moved: the panel stays at its top, with the buttons in sight.
      const [at, room] = [place.getBoundingClientRect(), plan.getBoundingClientRect()];
      plan.scrollBy?.(at.x - room.x - room.width / 2, at.y - room.y - room.height / 2);
    } else {
      place?.scrollIntoView?.({ block: 'center', inline: 'center' });
    }
  };
  // On opening, and again at each size: growing from the corner would push the reader out of view.
  useEffect(() => {
    centre();
  }, [zoom]);
  useLayoutEffect(() => {
    const drawn = canvas.current;
    if (!drawn) {
      return;
    }
    const near = areas && nearby(places, routes);
    const arrange = () => declutter(drawn, places, near);
    arrange();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(arrange) : null;
    observer?.observe(drawn);
    return () => observer?.disconnect();
  }, [places, routes, areas, zoom, asList]);

  const name = (place: ChartPlace | undefined) => <span {...marks}>{place?.name}</span>;
  const list = (some: ChartPlace[]) =>
    some.map((place, index) => (
      <li key={index} aria-current={place.here === 'at' ? 'location' : undefined}>
        {name(place)}
        {place.here && <strong> · {t(place.here === 'at' ? 'map.here' : 'map.from')}</strong>}
      </li>
    ));
  const route = ({ from, to, walked, closed }: ChartRoute, index: number) => (
    <li key={index}>
      {name(places[from])} – {name(places[to])}
      {walked && ` · ${t(walked === 'now' ? 'map.walked' : 'map.walkedEarlier')}`}
      {closed && ` · ${t('map.closed')}`}
    </li>
  );
  const earlier = places.filter((place) => !place.thisRun);

  const ways = lines.map(({ route: { walked }, path }, index) => (
    <g key={index}>
      <WayLine className="chart-halo" through={path} />
      <WayLine data-walked={walked ?? 'never'} through={path} />
    </g>
  ));
  const tools = !simple && (
    <div className="row map-tools">
      <button type="button" className="quiet" onClick={() => setAsList(!asList)}>
        {t(asList ? 'map.showDrawing' : 'map.showList')}
      </button>
      {!asList && (
        <>
          <button type="button" className="quiet" onClick={centre}>
            {t('map.centre')}
          </button>
          <button
            type="button"
            className="quiet"
            disabled={zoom === 0}
            onClick={() => setZoom(zoom - 1)}
          >
            {t('map.zoomOut')}
          </button>
          <button
            type="button"
            className="quiet"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom(zoom + 1)}
          >
            {t('map.zoomIn')}
          </button>
        </>
      )}
    </div>
  );
  const legend = !simple && (
    <>
      <p className="aside">{t('map.chartLegend')}</p>
      {areas && (
        <p className="aside">
          {t('map.fogLegend')}
          {areas.some((area) => !area.thisRun) && ` ${t('map.fogEarlier')}`}
        </p>
      )}
    </>
  );
  const drawing = (
    <>
      {/* Focusable, so that the map can be scrolled from the keyboard. */}
      <div
        className="chart"
        data-areas={areas && ''}
        role="group"
        aria-label={t('map.drawing')}
        tabIndex={0}
      >
        <div
          ref={canvas}
          className="chart-canvas"
          style={{
            ...size(image, zoom, areas !== undefined),
            // Its room is there before the picture is.
            aspectRatio: `${image.width} / ${image.height}`,
          }}
        >
          {image.address !== undefined && <img src={image.address} alt={image.alt} {...marks} />}
          {/* The list below says what is drawn over the picture. */}
          <div aria-hidden="true">
            {areas && <Fog width={image.width} height={image.height} areas={areas} />}
            <svg
              viewBox={`0 0 ${image.width} ${image.height}`}
              preserveAspectRatio="none"
              focusable="false"
            >
              {areas ? (
                // Over the veil, to be read in the parts seen earlier too, and only where the
                // picture is uncovered: nothing is drawn on the rest.
                <>
                  <clipPath id={clipId}>
                    {areas.map(({ corners }, index) => (
                      <polygon key={index} points={cornerList(corners)} />
                    ))}
                  </clipPath>
                  <g clipPath={`url(#${clipId})`}>{ways}</g>
                </>
              ) : (
                ways
              )}
            </svg>
            {/* A way shut where the picture is covered is told by the list only. */}
            {lines.map(({ route: { closed }, path }, index) => {
              const [x, y] = halfWay(path);
              const seen = !areas || areas.some(({ corners }) => inside(corners, x, y));
              return closed && seen ? (
                <span key={index} className="chart-cross" style={position(x, y)} />
              ) : null;
            })}
            {places.map((place, index) => (
              <div
                key={index}
                ref={place.here ? here : undefined}
                className="chart-place"
                data-here={place.here ?? undefined}
                data-earlier={!place.thisRun}
                style={position(place.x, place.y)}
              >
                <span className="chart-dot" />
                <span
                  className="chart-name"
                  style={{ transform: `translateX(-${across(place.x)}%)` }}
                >
                  <span {...marks}>{place.name}</span>
                </span>
              </div>
            ))}
            {named.map((area, index) => {
              const [x, y] = top(area);
              return (
                <span
                  key={index}
                  className="chart-area-name"
                  style={{ ...position(x, y), transform: `translateX(-${across(x)}%)` }}
                >
                  <span {...marks}>{area.name}</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
  // A plan that uncovers itself takes all the room there is under the buttons: the words that
  // explain it come after. A book keeps to one order, so nothing is made anew on the way.
  const Stage = areas ? 'div' : Fragment;

  return (
    <Panel title={own(OWN.mapTitle, t('map.title'))} name={PANEL_NAME} onClose={onClose}>
      <Stage {...(areas && !asList && STAGE)}>
        {tools}
        {!asList && !areas && legend}
        {!asList && drawing}
      </Stage>
      {!asList && areas && legend}
      <div className={asList ? 'map-list' : 'visually-hidden'}>
        {named.length > 0 && (
          <>
            <h3 id={areasId}>{t('map.areas')}</h3>
            <ul aria-labelledby={areasId}>
              {named.map((area, index) => (
                <li key={index}>
                  <span {...marks}>{area.name}</span>
                  {!area.thisRun && ` · ${t('map.seenEarlier')}`}
                </li>
              ))}
            </ul>
          </>
        )}
        <h3 id={thisId}>{t('map.thisRun')}</h3>
        <ol aria-labelledby={thisId}>{list(places.filter((place) => place.thisRun))}</ol>
        {earlier.length > 0 && (
          <>
            <h3 id={earlierId}>{t('map.earlier')}</h3>
            <ul aria-labelledby={earlierId}>{list(earlier)}</ul>
          </>
        )}
        {routes.length > 0 && (
          <>
            <h3 id={waysId}>{t('map.ways')}</h3>
            <ul aria-labelledby={waysId}>{routes.map(route)}</ul>
          </>
        )}
      </div>
    </Panel>
  );
}
