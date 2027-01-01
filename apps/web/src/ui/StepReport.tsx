/** What the last action did: the dice, then what changed. */
import type { Story } from '@bivio/engine';
import { useTranslation } from 'react-i18next';
import type { BookText } from '../books/catalogue';
import type { Snapshot } from '../game/controller';
import { dayWords } from '../game/day';
import { describeStep, type Change, type RollReport } from '../game/report';
import { useBookWords, type Name, type Say } from './words';

const faces = (dice: number[]) => dice.join(' + ');

function Roll({ roll, text }: { roll: RollReport; text: BookText }) {
  const { t } = useTranslation();
  const { sentence } = useBookWords(text);
  if (roll.kind === 'combat') {
    const { enemyHealth } = roll;
    const outcome = { enemy: 'combat.hitEnemy', hero: 'combat.hitYou', none: 'combat.even' };
    return (
      <div className="roll">
        <p>
          {roll.heroTotal === undefined
            ? t('combat.yourRoll', { dice: faces(roll.heroDice) })
            : t('combat.yourTotal', { dice: faces(roll.heroDice), total: roll.heroTotal })}
        </p>
        <p>
          {sentence((name) =>
            t('combat.enemyTotal', {
              name: name(roll.enemyKey),
              dice: faces(roll.enemyDice),
              total: roll.enemyTotal,
            }),
          )}
        </p>
        <p className="outcome">{t(outcome[roll.damaged ?? 'none'])}</p>
        {enemyHealth !== undefined && (
          <p>
            {sentence((name) =>
              t('combat.enemyHealth', {
                name: name(roll.enemyKey),
                health: enemyHealth,
                max: roll.enemyMaxHealth,
              }),
            )}
          </p>
        )}
      </div>
    );
  }

  const { bonus } = roll;
  let total: string | null = null;
  if (roll.total !== undefined) {
    const key = roll.rule === 'roll-under' ? 'roll.underTotal' : 'roll.overTotal';
    total = t(roll.target === undefined ? 'roll.total' : key, {
      total: roll.total,
      target: roll.target,
    });
  }
  return (
    <div className="roll">
      <p>{t('roll.dice', { dice: faces(roll.dice) })}</p>
      {roll.modifier !== undefined && <p>{t('roll.modifier', { value: roll.modifier })}</p>}
      {bonus && (
        <p>
          {sentence((name) => t('roll.bonus', { name: name(bonus.nameKey), value: bonus.value }))}
        </p>
      )}
      {total !== null && <p>{total}</p>}
      <p className="outcome">{t(roll.success ? 'roll.success' : 'roll.failure')}</p>
    </div>
  );
}

function useSentence(
  dayName: (day: number) => string | null,
): (change: Change, word: Name, say: Say) => string {
  const { t } = useTranslation();
  return (change, word, say) => {
    switch (change.kind) {
      case 'item': {
        const name = word(change.nameKey);
        const count = Math.abs(change.by);
        const key = change.by > 0 ? 'changes.gained' : 'changes.lost';
        return t(count === 1 ? key : `${key}Many`, { name, count });
      }
      case 'stat':
        return t('changes.stat', { name: word(change.nameKey), from: change.from, to: change.to });
      case 'note':
        return t(change.added ? 'changes.noteAdded' : 'changes.noteRemoved', {
          note: word(change.textKey),
        });
      case 'time': {
        const day = dayName(change.day);
        const slot = word(change.slotKey);
        return day === null
          ? t('changes.time', { day: change.day, slot })
          : t('changes.timeNamed', { day: say(day), slot });
      }
      case 'secret':
        return t('changes.secret', { title: word(change.titleKey) });
      case 'stayed':
        return t('changes.stayed');
    }
  };
}

export function StepReport({
  story,
  step,
  text,
}: {
  story: Story;
  step: NonNullable<Snapshot['step']>;
  text: BookText;
}) {
  const describe = useSentence((day) => dayWords(story, day, text));
  const { marks, sentence } = useBookWords(text);
  /** The book's own sentence for a change, when it has one. */
  const own = (change: Change, name: (key: string) => string) => {
    switch (change.kind) {
      case 'item': {
        const key = change.by > 0 ? 'ui.changes.gained' : 'ui.changes.lost';
        return Math.abs(change.by) === 1 ? text(key, { name: name(change.nameKey) }) : '';
      }
      case 'note': {
        const key = change.added ? 'ui.changes.noteAdded' : 'ui.changes.noteRemoved';
        return text(key, { note: name(change.textKey) });
      }
      default:
        return '';
    }
  };
  const { roll, changes } = describeStep(story, step.before, step.after);
  return (
    <>
      {roll && <Roll roll={roll} text={text} />}
      {changes.length > 0 && (
        <ul className="changes">
          {changes.map((change, i) =>
            own(change, (key) => key) ? (
              <li key={i} className="own-words" {...marks}>
                {sentence((name) => own(change, name))}
              </li>
            ) : (
              <li key={i}>{sentence((name, say) => describe(change, name, say))}</li>
            ),
          )}
        </ul>
      )}
    </>
  );
}
