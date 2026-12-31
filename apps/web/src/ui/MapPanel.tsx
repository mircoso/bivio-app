/**
 * Where the reader has been: a drawing for the eyes and a list that says the same, for those who
 * cannot see the drawing and for those who prefer it. The list is always there to be read.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import type { MapData, MapNode } from '../game/map';
import { OWN, useOwnWords } from './own-words';
import { Panel } from './Panel';
import { useBookWords } from './words';

/** The room of a place in the drawing, and the box in it, in em. */
const COLUMN = 11;
const ROW = 6.5;
const BOX = { width: 10, height: 4 };
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5];
/** More dots than this would not be counted at a glance: the list has the number. */
const MOST_DOTS = 5;
/** How the shortcut tells the map from the other panels. */
const PANEL_NAME = 'map';

export interface MapPanelProps {
  data: MapData;
  text: BookText;
  onClose: () => void;
}

export function MapPanel({ data, text, onClose }: MapPanelProps) {
  const { t } = useTranslation();
  const { marks } = useBookWords(text);
  const own = useOwnWords(text);
  const [asList, setAsList] = useState(false);
  const [zoom, setZoom] = useState(ZOOMS.indexOf(1));
  const here = useRef<HTMLDivElement>(null);
  const thisId = useId();
  const earlierId = useId();
  const columns = Math.max(1, ...data.nodes.map((node) => node.lane + 1));
  const rows = Math.max(1, ...data.nodes.map((node) => node.depth + 1));
  const width = columns * COLUMN;
  const height = rows * ROW;

  const centre = () => here.current?.scrollIntoView?.({ block: 'center', inline: 'center' });
  useEffect(() => {
    centre();
  }, []);

  const label = (node: MapNode) =>
    node.titled ? <span {...marks}>{node.label}</span> : <span>{node.label}</span>;

  const list = (nodes: MapNode[]) =>
    nodes.map((node, index) => (
      <li key={index} aria-current={node.current ? 'location' : undefined}>
        {label(node)}
        {node.current && <strong> · {t('map.here')}</strong>}
        {node.untaken > 0 && (
          <span className="aside"> · {t('map.untaken', { count: node.untaken })}</span>
        )}
      </li>
    ));
  const earlier = data.nodes.filter((node) => !node.thisRun);

  return (
    <Panel title={own(OWN.mapTitle, t('map.title'))} name={PANEL_NAME} onClose={onClose}>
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
          <p className="aside">{t('map.legend')}</p>
          {/* Focusable, so that the drawing can be scrolled from the keyboard. */}
          <div className="map" role="group" aria-label={t('map.drawing')} tabIndex={0}>
            <div
              className="map-canvas"
              aria-hidden="true"
              style={{
                fontSize: `${ZOOMS[zoom]}rem`,
                inlineSize: `${width}em`,
                blockSize: `${height}em`,
              }}
            >
              <svg viewBox={`0 0 ${width} ${height}`} focusable="false">
                {data.edges.map(({ from, to, thisRun }, index) => {
                  const [start, end] = [data.nodes[from], data.nodes[to]];
                  return start && end ? (
                    <line
                      key={index}
                      data-earlier={!thisRun}
                      x1={start.lane * COLUMN + BOX.width / 2}
                      y1={start.depth * ROW + BOX.height / 2}
                      x2={end.lane * COLUMN + BOX.width / 2}
                      y2={end.depth * ROW + BOX.height / 2}
                    />
                  ) : null;
                })}
              </svg>
              {data.nodes.map((node, index) => (
                <div
                  key={index}
                  ref={node.current ? here : undefined}
                  className="map-place"
                  data-current={node.current}
                  data-earlier={!node.thisRun}
                  style={{
                    insetInlineStart: `${node.lane * COLUMN}em`,
                    insetBlockStart: `${node.depth * ROW}em`,
                  }}
                >
                  <div className="map-name">{label(node)}</div>
                  <div className="map-stubs">
                    {Array.from({ length: Math.min(node.untaken, MOST_DOTS) }, (_, dot) => (
                      <span key={dot} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      <div className={asList ? 'map-list' : 'visually-hidden'}>
        <h3 id={thisId}>{t('map.thisRun')}</h3>
        <ol aria-labelledby={thisId}>{list(data.nodes.filter((node) => node.thisRun))}</ol>
        {earlier.length > 0 && (
          <>
            <h3 id={earlierId}>{t('map.earlier')}</h3>
            <ul aria-labelledby={earlierId}>{list(earlier)}</ul>
          </>
        )}
      </div>
    </Panel>
  );
}
