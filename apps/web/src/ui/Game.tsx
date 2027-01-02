/** A game in progress: the page, what just happened, what can be done and the character sheet. */
import { splitSounds, textValues, type Action, type GameState } from '@bivio/engine';
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, BookText } from '../books/catalogue';
import type { Snapshot } from '../game/controller';
import { chapterOpenedAt } from '../game/chapter';
import { chartData } from '../game/chart';
import { dayWords } from '../game/day';
import { mapOf } from '../game/map';
import { Actions } from './Actions';
import { adInPage } from './adPlaces';
import { AdInText, AdWatch } from './AdUnit';
import { ChapterEnd, ChapterEndWays } from './ChapterEnd';
import { ChartPanel } from './ChartPanel';
import { MapPanel } from './MapPanel';
import { Panel } from './Panel';
import { GrownUps } from './GrownUps';
import { OWN, useOwnWords } from './own-words';
import { useMoodTheme } from './mood';
import { SaveStatus } from './SaveStatus';
import { RestartQuestion, type Restart } from './RestartQuestion';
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
  restart: Restart;
  onSaves: () => void;
  /** From the pause at the end of a chapter: on with the next, or out of the book. */
  onGoOn: () => void;
  onStop: () => void;
  /** Whether a long page may have an advert, where the book may have any. */
  adverts?: boolean;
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
 * the control they used is still there, as when fighting round after round. So it is from the pause
 * at the end of a chapter to the page that follows.
 */
function useFocusOnPage(state: GameState, paused: boolean, acted: RefObject<boolean>) {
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
  }, [state, paused, acted]);
  return page;
}

export function Game(props: GameProps) {
  const { book, text, snapshot, state, acted, onAction, restart, onSaves, onGoOn, onStop } = props;
  const [mapOpen, setMapOpen] = useState(false);
  const [toggleMap] = useState(() => () => setMapOpen((open) => !open));
  const { story, engine } = book;
  /** A large picture on top of each page, and only the panels the book uses. */
  const inPictures = story.layout === 'picture';
  const hasSheet = sheetUsed(story);
  const hasMap = !inPictures || story.map !== undefined;
  /** The last page of the chapter that has just ended; null when the next one is being read. */
  const ended = snapshot.paused && snapshot.step ? snapshot.step.before : null;
  const values = textValues(story, state, text);
  useMapShortcut(toggleMap, hasMap && !ended);
  const { t } = useTranslation();
  const { marks, words, sentence } = useBookWords(text);
  const own = useOwnWords(text);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const sheetId = useId();
  const turn = useTurn(state);
  const page = useFocusOnPage(state, ended !== null, acted);
  // The pause is still of the chapter that ends: its picture and its colours stay.
  const section = story.sections[(ended ?? state).sectionId];
  useMoodTheme(section?.mood, section?.mood ? story.themes[section.mood] : undefined);
  const slot = state.calendar && story.calendar?.slots[state.calendar.slot];
  const dayName = state.calendar && dayWords(story, state.calendar.day, text);
  const opening = chapterOpenedAt(story, state);
  // A book with a map of its own shows that; the others a drawing of the pages gone through.
  const chart = mapOpen ? chartData(book, state, text) : null;
  const paragraphs = engine
    .text(state)
    .flatMap((key) => text(key, values).split('\n'))
    .filter(Boolean);
  /** The paragraph an advert stands before. */
  const adBefore =
    __WITH_ADS__ && props.adverts && !ended ? adInPage(book, state, paragraphs) : null;

  const scene = (
    <Picture
      book={book}
      picture={section?.image}
      kind="scene"
      text={text}
      values={ended ? textValues(story, ended, text) : values}
    />
  );
  const tools = (
    <div className="tools">
      {state.calendar && slot && (
        <p className="clock">
          {sentence((name, say) =>
            dayName === null
              ? t('reader.time', { day: state.calendar?.day, slot: name(slot.nameKey) })
              : t('reader.timeNamed', { day: say(dayName), slot: name(slot.nameKey) }),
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
          <GrownUps onSaves={onSaves} onRestart={() => setConfirming(true)}>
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

  const pause = ended && {
    story,
    text,
    before: ended,
    kept: snapshot.notSaved ? null : snapshot.stepKept,
    page,
    onGoOn,
    onStop,
  };

  return (
    <div className="game">
      {!inPictures && !pause && tools}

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

      {!inPictures && !pause && sheet}

      {__WITH_ADS__ && props.adverts && <AdWatch book={book} />}

      <div className="story">
        {inPictures && scene}
        {/* For a child the page comes first: what has changed is said after it. */}
        {!inPictures && report}
        {!inPictures && !pause && scene}
        {pause ? (
          <ChapterEnd {...pause} />
        ) : (
          <article
            key={turn}
            ref={page}
            className="page"
            tabIndex={-1}
            {...marks}
            data-mood={section?.mood}
            data-turned={turn > 0}
          >
            {opening && <h2 className="chapter">{words(opening.titleKey, values)}</h2>}
            {paragraphs.map((paragraph, index) => (
              <Fragment key={index}>
                {__WITH_ADS__ && index === adBefore && <AdInText />}
                <p>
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
              </Fragment>
            ))}
          </article>
        )}
        {inPictures && report}
        {pause ? (
          <ChapterEndWays {...pause} />
        ) : (
          <Actions
            book={book}
            text={text}
            state={state}
            refused={snapshot.refused}
            onAction={(action) => onAction(state, action)}
            restart={restart}
          />
        )}
        {pause && (!inPictures || snapshot.notSaved) && <SaveStatus snapshot={snapshot} />}
      </div>

      {inPictures && !pause && tools}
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
        <RestartQuestion
          {...restart}
          ended={state.status === 'ended'}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
