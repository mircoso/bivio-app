/** What the reader can do on a page: one branch of the path for each way there is. */
import {
  textValues,
  type Action,
  type ChoiceView,
  type EngineErrorCode,
  type GameState,
} from '@bivio/engine';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Book, BookText } from '../books/catalogue';
import { dayWords, isNameShared } from '../game/day';
import { requirementText } from '../game/requirement';
import { RestartQuestion, type Restart } from './RestartQuestion';
import { libraryAddress } from './shelfFilter';
import { useBookWords } from './words';

export interface ActionsProps {
  book: Book;
  text: BookText;
  state: GameState;
  refused: EngineErrorCode | null;
  onAction: (action: Action) => void;
  restart: Restart;
}

function Branch({ label, onPress }: { label: ReactNode; onPress: () => void }) {
  return (
    <li>
      <button type="button" className="way" onClick={onPress}>
        {label}
      </button>
    </li>
  );
}

/** One way of a page of choices: open to be taken, or closed with what it asks for. */
function Way({ choice, book, text, state, onAction }: ActionsProps & { choice: ChoiceView }) {
  const { t, i18n } = useTranslation();
  const { words, sentence } = useBookWords(text);
  const { story } = book;
  const values = textValues(story, state, text);
  const label = words(choice.textKey, values);
  if (choice.available) {
    return <Branch label={label} onPress={() => onAction({ type: 'choose', choice: choice.id })} />;
  }
  let reason: ReactNode = t('locked.generic');
  const { requirement } = choice;
  if (choice.lockedTextKey !== undefined) {
    reason = words(choice.lockedTextKey, values);
  } else if (requirement) {
    reason = sentence((name, say) => {
      const dayName = (day: number) => {
        const called = dayWords(story, day, text);
        return called !== null && isNameShared(story, day, state.calendar?.day ?? 1)
          ? t('locked.dayNumbered', { name: say(called), day })
          : called && say(called);
      };
      return t('locked.need', { needs: requirementText(story, requirement, i18n, name, dayName) });
    });
  }
  return (
    <li className="closed">
      <span className="visually-hidden">{t('locked.label')} </span>
      <span className="way">{label}</span> <span className="why">{reason}</span>
    </li>
  );
}

/**
 * The ways of a page: those in no group first, then each group under its heading, in the order the
 * story declares. A group with nothing to show leaves no trace.
 */
function Choices(props: ActionsProps) {
  const { book, text, state } = props;
  const { words } = useBookWords(text);
  const id = useId();
  const views = book.engine.choices(state);
  const values = textValues(book.story, state, text);
  // Keyed by page too, so that a button is never reused for another page's choice.
  const ways = (list: ChoiceView[]) =>
    list.map((choice) => (
      <Way key={`${state.sectionId}.${choice.id}`} {...props} choice={choice} />
    ));
  const groups = book.story.groups
    .map((group) => ({ ...group, views: views.filter((view) => view.group === group.id) }))
    .filter((group) => group.views.length > 0);
  const loose = views.filter((view) => view.group === undefined);
  return (
    <>
      {(loose.length > 0 || groups.length === 0) && <ul className="fork">{ways(loose)}</ul>}
      {groups.map((group) => (
        <div key={group.id}>
          <h2 className="group" id={`${id}-${group.id}`}>
            {words(group.titleKey, values)}
          </h2>
          <ul className="fork" aria-labelledby={`${id}-${group.id}`}>
            {ways(group.views)}
          </ul>
        </div>
      ))}
    </>
  );
}

function AnswerForm({ book, state, refused, onAction }: ActionsProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const id = useId();
  const section = book.story.sections[state.sectionId];
  const variable = section?.type === 'input' ? book.story.variables[section.variable] : undefined;
  const maxLength = variable?.maxLength ?? 0;
  const invalid = refused === 'invalid-answer';
  const optional = variable?.fallbackKey !== undefined;
  const described = [optional && `${id}-optional`, invalid && `${id}-error`].filter(Boolean);
  return (
    <form
      className="answer"
      onSubmit={(event) => {
        event.preventDefault();
        onAction({ type: 'answer', value });
      }}
    >
      <label htmlFor={id}>{t('input.label')}</label>
      {optional && (
        <p id={`${id}-optional`} className="aside">
          {t('input.optional')}
        </p>
      )}
      <input
        id={id}
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        aria-invalid={invalid}
        aria-describedby={described.length > 0 ? described.join(' ') : undefined}
        onChange={(event) => setValue(event.target.value)}
      />
      {invalid && (
        <p role="alert" id={`${id}-error`}>
          {t('input.invalid', { count: maxLength })}
        </p>
      )}
      <button type="submit">{t('input.submit')}</button>
    </form>
  );
}

function CombatStatus({ book, text, state }: ActionsProps) {
  const { t } = useTranslation();
  const { sentence } = useBookWords(text);
  const { story } = book;
  const section = story.sections[state.sectionId];
  if (section?.type !== 'combat' || state.enemyHealth === null) {
    return null;
  }
  const health = story.combat && story.stats[story.combat.healthStat];
  return (
    <div className="combatants">
      <p>
        {sentence((name) =>
          t('combat.enemyHealth', {
            name: name(section.enemy.nameKey),
            health: state.enemyHealth,
            max: section.enemy.health,
          }),
        )}
      </p>
      {health && !health.hidden && (
        <p>
          {sentence((name) =>
            t('combat.yourHealth', {
              name: name(health.nameKey),
              health: state.stats[story.combat?.healthStat ?? ''],
            }),
          )}
        </p>
      )}
    </div>
  );
}

function Ending({ book, text, state, restart }: ActionsProps) {
  const { t } = useTranslation();
  const { sentence } = useBookWords(text);
  const section = book.story.sections[state.sectionId];
  const ending = section?.type === 'ending' ? book.story.endings[section.ending] : undefined;
  const [confirming, setConfirming] = useState(false);
  // With nothing to forget there is nothing to ask: the game is over. Nor is a child asked: in a
  // picture book what forgets is behind the gate for grown-ups.
  const asks = restart.remembered && book.story.layout !== 'picture';
  return (
    <div className="panel ending">
      {ending && <p>{sentence((name) => t('ending.reached', { title: name(ending.titleKey) }))}</p>}
      <button type="button" onClick={asks ? () => setConfirming(true) : restart.onRestart}>
        {t('ending.again')}
      </button>
      <a href={libraryAddress()}>{t('ending.library')}</a>
      {confirming && <RestartQuestion {...restart} ended onClose={() => setConfirming(false)} />}
    </div>
  );
}

export function Actions(props: ActionsProps) {
  const { book, state, onAction } = props;
  const { t } = useTranslation();
  if (state.status === 'ended') {
    return <Ending {...props} />;
  }
  const section = book.story.sections[state.sectionId];
  const pending = state.pendingSectionId !== null;
  const canFlee = book.engine.actions(state).some((action) => action.type === 'flee');

  return (
    <nav aria-label={t('reader.choices')}>
      {pending ? (
        <>
          <p className="redirect">{t('reader.redirect')}</p>
          <ul className="fork">
            <Branch label={t('reader.continue')} onPress={() => onAction({ type: 'continue' })} />
          </ul>
        </>
      ) : section?.type === 'input' ? (
        <AnswerForm key={state.sectionId} {...props} />
      ) : section?.type === 'choices' ? (
        <Choices {...props} />
      ) : (
        <>
          {section?.type === 'combat' && <CombatStatus {...props} />}
          <ul className="fork">
            {section?.type === 'check' && (
              <Branch label={t('roll.action')} onPress={() => onAction({ type: 'roll' })} />
            )}
            {section?.type === 'combat' && (
              <Branch label={t('combat.attack')} onPress={() => onAction({ type: 'attack' })} />
            )}
            {canFlee && (
              <Branch label={t('combat.flee')} onPress={() => onAction({ type: 'flee' })} />
            )}
          </ul>
        </>
      )}
    </nav>
  );
}
