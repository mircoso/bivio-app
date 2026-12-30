/**
 * Whether the game in progress is kept, and since when. The line is always there, empty until the
 * first write is over: the page must not move down when that happens.
 */
import { useTranslation } from 'react-i18next';
import type { Snapshot } from '../game/controller';

export function SaveStatus({ snapshot }: { snapshot: Snapshot }) {
  const { t, i18n } = useTranslation();
  const { notSaved, blocked, savedAt } = snapshot;
  if (notSaved) {
    // A node of its own, so that it is announced as it appears.
    return (
      <p key="not-saved" className="save-status" role="alert">
        {t(blocked ? 'save.blocked' : 'save.failed')}
      </p>
    );
  }
  const time =
    savedAt &&
    new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(new Date(savedAt));
  return <p className="save-status">{time && t('save.saved', { time })}</p>;
}
