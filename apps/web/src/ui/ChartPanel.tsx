/**
 * The map a book draws of itself: its picture, the places the reader has been to and the ways
 * between them, and a list that says the same. It is given nothing else of the book.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import type { ChartData, ChartPlace, ChartRoute } from '../game/chart';
import { uncovered } from './declutter';
import { Panel } from './Panel';
import { useBookWords } from './words';

/** How the shortcut tells this map from the other panels. */
const PANEL_NAME = 'map';
/** The width of the picture, as a part of the room for it. */
const ZOOMS = [100, 150, 200, 300];

/** Whose name is kept first where two would cover each other. */
const rank = (place: ChartPlace) =>
  place.here === 'at' ? 0 : place.here === 'from' ? 1 : place.thisRun ? 2 : 3;

/**
 * Hides the names that would cover one more telling; the list beside the map has them all. Run
 * again whenever the map changes size.
 */
function declutter(canvas: HTMLElement, places: readonly ChartPlace[]) {
  const names = [...canvas.querySelectorAll<HTMLElement>('.chart-name')];
  const order = names
    .map((_, index) => index)
    .sort((a, b) => rank(places[a] as ChartPlace) - rank(places[b] as ChartPlace) || a - b);
  const boxes = names.map((name) => name.getBoundingClientRect());
  uncovered(boxes, order).forEach((visible, index) => {
    names[index]?.toggleAttribute('data-covered', !visible);
  });
}

export interface ChartPanelProps {
  data: ChartData;
  text: BookText;
  onClose: () => void;
}

export function ChartPanel({ data, text, onClose }: ChartPanelProps) {
  const { t } = useTranslation();
  const { marks } = useBookWords(text);
  const [asList, setAsList] = useState(false);
  const [zoom, setZoom] = useState(0);
  const here = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const thisId = useId();
  const earlierId = useId();
  const waysId = useId();
  const { image, places, routes } = data;
  const across = (x: number) => (x / image.width) * 100;
  const down = (y: number) => (y / image.height) * 100;
  const position = (x: number, y: number) => ({
    insetInlineStart: `${across(x)}%`,
    insetBlockStart: `${down(y)}%`,
  });
  const lines = routes.flatMap((route) => {
    const [from, to] = [places[route.from], places[route.to]];
    return from && to ? [{ route, from, to }] : [];
  });

  const centre = () => here.current?.scrollIntoView?.({ block: 'center', inline: 'center' });
  // On opening, and again at each size: growing from the corner would push the reader out of view.
  useEffect(() => {
    centre();
  }, [zoom]);
  useLayoutEffect(() => {
    const drawn = canvas.current;
    if (!drawn) {
      return;
    }
    const arrange = () => declutter(drawn, places);
    arrange();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(arrange) : null;
    observer?.observe(drawn);
    return () => observer?.disconnect();
  }, [places, zoom, asList]);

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

  return (
    <Panel title={t('map.title')} name={PANEL_NAME} onClose={onClose}>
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
      {!asList && (
        <>
          <p className="aside">{t('map.chartLegend')}</p>
          {/* Focusable, so that the map can be scrolled from the keyboard. */}
          <div className="chart" role="group" aria-label={t('map.drawing')} tabIndex={0}>
            <div
              ref={canvas}
              className="chart-canvas"
              style={{
                inlineSize: `${ZOOMS[zoom]}%`,
                // Its room is there before the picture is.
                aspectRatio: `${image.width} / ${image.height}`,
              }}
            >
              {image.address !== undefined && (
                <img src={image.address} alt={image.alt} {...marks} />
              )}
              {/* The list below says what is drawn over the picture. */}
              <div aria-hidden="true">
                <svg
                  viewBox={`0 0 ${image.width} ${image.height}`}
                  preserveAspectRatio="none"
                  focusable="false"
                >
                  {lines.map(({ route: { walked }, from, to }, index) => {
                    const ends = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
                    return (
                      <g key={index}>
                        <line className="chart-halo" {...ends} />
                        <line data-walked={walked ?? 'never'} {...ends} />
                      </g>
                    );
                  })}
                </svg>
                {lines.map(({ route: { closed }, from, to }, index) =>
                  closed ? (
                    <span
                      key={index}
                      className="chart-cross"
                      style={position((from.x + to.x) / 2, (from.y + to.y) / 2)}
                    />
                  ) : null,
                )}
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
                      {...marks}
                    >
                      {place.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
      <div className={asList ? 'map-list' : 'visually-hidden'}>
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
