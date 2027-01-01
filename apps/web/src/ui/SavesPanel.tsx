/** The saves of a book: make one, take one up again, rename it or remove it. */
import { chapterOf, textValues } from '@bivio/engine';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, BookText } from '../books/catalogue';
import type { GameController, SlotResult, SlotView, Snapshot } from '../game/controller';
import { placeOf } from '../game/map';
import { MAX_SLOT_NAME, sameName, slotName } from '../saves/slots';
import { Confirm } from './Confirm';
import { Panel } from './Panel';
import { useBookWords } from './words';

export interface SavesPanelProps {
  book: Book;
  text: BookText;
  snapshot: Snapshot;
  controller: GameController;
  onClose: () => void;
  /** A save has become the game in progress. */
  onLoaded: () => void;
}

/** How the panel of the saves is told from the others. */
const PANEL_NAME = 'saves';

interface Question {
  kind: 'load' | 'replace' | 'remove';
  slot: SlotView;
}

function problemKey(problem: NonNullable<SlotView['problem']>) {
  if (problem === 'damaged' || problem === 'invalid-save') {
    return 'saves.damaged';
  }
  return problem === 'newer-save-version' ? 'saves.newer' : 'saves.incompatible';
}

/** What is lost by loading over the game in progress, which may be one that cannot be opened. */
function loadBodyKey(problem: Snapshot['problem']) {
  if (problem?.kind !== 'game') {
    return 'saves.loadBody';
  }
  return problem.code === 'newer-save-version' ? 'saves.loadBodyNewer' : 'saves.loadBodyUnreadable';
}

export function SavesPanel(props: SavesPanelProps) {
  const { book, text, snapshot, controller, onClose, onLoaded } = props;
  const { t, i18n } = useTranslation();
  const { marks } = useBookWords(text);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [result, setResult] = useState<SlotResult | null>(null);
  const { state, slots, busy, problem } = snapshot;
  // A game that cannot be opened here may still be one that would be missed.
  const atStake = state?.status === 'playing' || problem?.kind === 'game';
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const called = (slot: SlotView) => slot.name ?? t('saves.unnamed');

  const place = (slot: SlotView) => {
    const saved = slot.state;
    if (!saved) {
      return null;
    }
    const visited = [
      ...new Set([...snapshot.memory.visited, ...saved.memory.visited, ...saved.visited]),
    ];
    const values = textValues(book.story, saved, text);
    const chapter = chapterOf(book.story, saved.sectionId);
    const called = placeOf(
      book,
      saved.sectionId,
      visited,
      text,
      (number) => t('map.place', { number }),
      values,
    );
    return chapter ? `${text(chapter.titleKey, values)} · ${called}` : called;
  };

  const save = async (written: string, replace?: SlotView) => {
    const outcome = await controller.saveSlot(written, replace);
    // The name is taken: by which save is read from the list as it is now.
    const kept = slotName(written);
    if (outcome === 'exists' && kept !== null) {
      const namesake = controller
        .snapshot()
        .slots.find((slot) => slot.name !== null && sameName(slot.name, kept));
      if (namesake) {
        setResult(null);
        setQuestion({ kind: 'replace', slot: namesake });
        return;
      }
    }
    setResult(outcome);
    if (outcome === 'done') {
      setName('');
    }
  };

  const load = async (slot: SlotView) => {
    const outcome = await controller.loadSlot(slot);
    if (outcome === 'done') {
      onLoaded();
    } else {
      setResult(outcome);
    }
  };

  const rename = async (event: FormEvent, slot: SlotView) => {
    event.preventDefault();
    const outcome = await controller.renameSlot(slot, renaming?.name ?? '');
    setResult(outcome);
    if (outcome === 'done') {
      setRenaming(null);
    }
  };

  const answer = async ({ kind, slot }: Question) => {
    setQuestion(null);
    if (kind === 'load') {
      await load(slot);
    } else if (kind === 'replace') {
      await save(name, slot);
    } else {
      setResult(await controller.deleteSlot(slot));
    }
  };

  return (
    <Panel title={t('saves.title')} name={PANEL_NAME} onClose={onClose}>
      {snapshot.blocked ? (
        <p className="notice">{t('saves.blocked')}</p>
      ) : (
        <>
          {state && (
            <form
              className="answer"
              onSubmit={(event) => {
                event.preventDefault();
                void save(name);
              }}
            >
              <label htmlFor="save-name">{t('saves.name')}</label>
              <input
                id="save-name"
                value={name}
                maxLength={MAX_SLOT_NAME}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
              <button type="submit" disabled={busy}>
                {t('saves.save')}
              </button>
            </form>
          )}
          <p role="status" className="saves-result">
            {result &&
              t(`saves.${result === 'outdated' ? 'failed' : result}`, { count: MAX_SLOT_NAME })}
          </p>
          <h3>{t('saves.list')}</h3>
          {slots.length === 0 && <p>{t('saves.none')}</p>}
          <ul className="slots">
            {slots.map((slot) => (
              <li key={slot.id}>
                <p className="slot-name">{called(slot)}</p>
                <p className="aside">
                  {slot.savedAt && <span>{when.format(new Date(slot.savedAt))}</span>}
                  {slot.state && (
                    <>
                      {' · '}
                      <span {...marks}>{place(slot)}</span>
                      {' · '}
                      <span>{t('saves.run', { run: slot.state.run })}</span>
                    </>
                  )}
                </p>
                {slot.problem && <p>{t(problemKey(slot.problem))}</p>}
                {renaming?.id === slot.id ? (
                  <form className="answer" onSubmit={(event) => void rename(event, slot)}>
                    <label htmlFor="save-new-name">{t('saves.newName')}</label>
                    <input
                      id="save-new-name"
                      value={renaming.name}
                      maxLength={MAX_SLOT_NAME}
                      autoComplete="off"
                      ref={(element) => element?.focus()}
                      onChange={(event) => setRenaming({ id: slot.id, name: event.target.value })}
                    />
                    <div className="row">
                      <button type="submit" disabled={busy}>
                        {t('saves.confirmName')}
                      </button>
                      <button type="button" className="quiet" onClick={() => setRenaming(null)}>
                        {t('saves.cancel')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="row">
                    {slot.state && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={t('saves.load', { name: called(slot) })}
                        onClick={() =>
                          atStake ? setQuestion({ kind: 'load', slot }) : void load(slot)
                        }
                      >
                        {t('saves.loadShort')}
                      </button>
                    )}
                    {slot.state && (
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        aria-label={t('saves.rename', { name: called(slot) })}
                        onClick={() => setRenaming({ id: slot.id, name: called(slot) })}
                      >
                        {t('saves.renameShort')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      aria-label={t('saves.remove', { name: called(slot) })}
                      onClick={() => setQuestion({ kind: 'remove', slot })}
                    >
                      {t('saves.removeShort')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {question && (
        <Confirm
          title={t(`saves.${question.kind}Title`, { name: called(question.slot) })}
          body={t(question.kind === 'load' ? loadBodyKey(problem) : `saves.${question.kind}Body`)}
          keep={t('saves.cancel')}
          yes={t(`saves.${question.kind}Yes`)}
          onKeep={() => setQuestion(null)}
          onYes={() => void answer(question)}
        />
      )}
    </Panel>
  );
}
