/** A game in progress: the page, what just happened, what can be done and the character sheet. */
import { splitSounds, type Action, type GameState } from '@bivio/engine';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, BookText } from '../books/catalogue';
import type { Snapshot } from '../game/controller';
import { chartData } from '../game/chart';
import { mapOf } from '../game/map';
import { Actions } from './Actions';
import { ChartPanel } from './ChartPanel';
import { MapPanel } from './MapPanel';
import { Panel } from './Panel';
import { GrownUps } from './GrownUps';
import { OWN, useOwnWords } from './own-words';
import { useMoodTheme } from './mood';
import { SaveStatus } from './SaveStatus';
import { Confirm } from './Confirm';
import { Picture } from './Picture';
import { Sheet, sheetUsed } from './Sheet';
import { StepReport } from './StepReport';
import { useBookWords } from './words';

/** How the panel of the sheet is told from the others. */
const SHEET_PANEL = 'sheet';

export interface GameProps {
  book: Book;
  text: BookText;
  snapshot: Snapshot;
  state: GameState;
  acted: RefObject<boolean>;
  onAction: (from: GameState, action: Action) => void;
  onRestart: () => void;
  onSaves: () => void;
}

/**
 * Alt and M opens and closes the map; with Ctrl too it is AltGr, which types a character. Another
 * panel or a question has the reader's attention first: the map is not put over it.
 */
function useMapShortcut(toggle: () => void, offered: boolean) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.code === 'KeyM' && event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (offered && !document.querySelector('dialog[open]:not([data-panel="map"])')) {
          toggle();
        }
      }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [toggle, offered]);
}

/** Counts the states shown, so that each one can be told from the one before. */
function useTurn(state: GameState): number {
  const [turn, setTurn] = useState({ state, number: 0 });
  if (turn.state !== state) {
    setTurn({ state, number: turn.number + 1 });
  }
  return turn.number;
}

/**
 * After an action the focus goes to the new page, unless the reader is still where they were and
 * the control they used is still there, as when fighting round after round.
 */
function useFocusOnPage(state: GameState, acted: RefObject<boolean>) {
  const page = useRef<HTMLElement>(null);
  const section = useRef<string | null>(null);
  useEffect(() => {
    const moved = section.current !== state.sectionId;
    section.current = state.sectionId;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (acted.current && (moved || lost)) {
      window.scrollTo(0, 0);
      page.current?.focus({ preventScroll: true });
    }
  }, [state, acted]);
  return page;
}

export function Game(props: GameProps) {
  const { book, text, snapshot, state, acted, onAction, onRestart, onSaves } = props;
  const [mapOpen, setMapOpen] = useState(false);
  const [toggleMap] = useState(() => () => setMapOpen((open) => !open));
  const { story, engine } = book;
  /** A large picture on top of each page, and only the panels the book uses. */
  const inPictures = story.layout === 'picture';
  const hasSheet = sheetUsed(story);
  const hasMap = !inPictures || story.map !== undefined;
  useMapShortcut(toggleMap, hasMap);
  const { t } = useTranslation();
  const { marks, sentence } = useBookWords(text);
  const own = useOwnWords(text);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const sheetId = useId();
  const turn = useTurn(state);
  const page = useFocusOnPage(state, acted);
  const section = story.sections[state.sectionId];
  useMoodTheme(section?.mood, section?.mood ? story.themes[section.mood] : undefined);
  const slot = state.calendar && story.calendar?.slots[state.calendar.slot];
  // A book with a map of its own shows that; the others a drawing of the pages gone through.
  const chart = mapOpen ? chartData(book, state, text) : null;
  const paragraphs = engine
    .text(state)
    .flatMap((key) => text(key, state.variables).split('\n'))
    .filter(Boolean);

  const scene = (
    <Picture
      book={book}
      picture={section?.image}
      kind="scene"
      text={text}
      variables={state.variables}
    />
  );
  const tools = (
    <div className="tools">
      {state.calendar && slot && (
        <p className="clock">
          {sentence((name) =>
            t('reader.time', { day: state.calendar?.day, slot: name(slot.nameKey) }),
          )}
        </p>
      )}
      {hasSheet && (
        <button
          type="button"
          className="quiet sheet-toggle"
          aria-expanded={sheetOpen}
          // In a picture book the sheet comes over the page, where a child sees it open.
          aria-haspopup={inPictures ? 'dialog' : undefined}
          aria-controls={inPictures ? undefined : sheetId}
          onClick={() => setSheetOpen(!sheetOpen)}
        >
          {sheetOpen && !inPictures
            ? own(OWN.sheetClose, t('sheet.hide'))
            : own(OWN.sheetOpen, t('sheet.show'))}
        </button>
      )}
      {hasMap && (
        <button
          type="button"
          className="quiet"
          title={t('map.shortcut')}
          aria-keyshortcuts="Alt+M"
          onClick={toggleMap}
        >
          {own(OWN.mapOpen, t('map.open'))}
        </button>
      )}
      {inPictures ? (
        <>
          <GrownUps
            onSaves={onSaves}
            onRestart={state.status === 'playing' ? () => setConfirming(true) : undefined}
          >
            <SaveStatus snapshot={snapshot} />
          </GrownUps>
          {/* A game that is not being kept is told to whoever is reading, child or not. */}
          {snapshot.notSaved && <SaveStatus snapshot={snapshot} />}
        </>
      ) : (
        <>
          <button type="button" className="quiet" onClick={onSaves}>
            {t('saves.open')}
          </button>
          {state.status === 'playing' && (
            <button type="button" className="quiet" onClick={() => setConfirming(true)}>
              {t('reader.newGame')}
            </button>
          )}
          <SaveStatus snapshot={snapshot} />
        </>
      )}
    </div>
  );
  const report = (
    // Always here, so that what appears in it is announced.
    <div role="status" className="report">
      {/* New nodes at every turn, so that a sentence already there is announced again. */}
      {snapshot.step && <StepReport key={turn} story={story} step={snapshot.step} text={text} />}
    </div>
  );
  const sheet = hasSheet && (
    <Sheet id={sheetId} open={sheetOpen} story={story} state={state} text={text} />
  );

  return (
    <div className="game">
      {!inPictures && tools}

      {mapOpen &&
        (chart ? (
          <ChartPanel
            data={chart}
            text={text}
            simple={inPictures}
            onClose={() => setMapOpen(false)}
          />
        ) : (
          <MapPanel
            data={mapOf(book, state, text, (number) => t('map.place', { number }))}
            text={text}
            onClose={() => setMapOpen(false)}
          />
        ))}

      {!inPictures && sheet}

      <div className="story">
        {inPictures && scene}
        {/* For a child the page comes first: what has changed is said after it. */}
        {!inPictures && report}
        {!inPictures && scene}
        <article
          key={turn}
          ref={page}
          className="page"
          tabIndex={-1}
          {...marks}
          data-mood={section?.mood}
          data-turned={turn > 0}
        >
          {paragraphs.map((paragraph, index) => (
            <p key={index}>
              {splitSounds(paragraph, story.sounds).map((piece, at) =>
                piece.size ? (
                  <span key={at} className="sound" data-size={piece.size}>
                    {piece.text}
                  </span>
                ) : (
                  piece.text
                ),
              )}
            </p>
          ))}
        </article>
        {inPictures && report}
        <Actions
          book={book}
          text={text}
          state={state}
          refused={snapshot.refused}
          onAction={(action) => onAction(state, action)}
          onRestart={onRestart}
        />
      </div>

      {inPictures && tools}
      {inPictures && sheetOpen && (
        <Panel
          title={own(OWN.sheetTitle, t('sheet.title'))}
          closeLabel={own(OWN.sheetClose, t('panel.close'))}
          name={SHEET_PANEL}
          onClose={() => setSheetOpen(false)}
        >
          {sheet}
        </Panel>
      )}

      {confirming && (
        <Confirm
          onKeep={() => setConfirming(false)}
          onYes={() => {
            setConfirming(false);
            onRestart();
          }}
        />
      )}
    </div>
  );
}
