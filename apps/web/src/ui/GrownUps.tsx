/**
 * What would undo or leave a child's reading, two steps away: one button opens a panel whose way
 * out is the large one, and only a second, deliberate press shows the actions.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Panel } from './Panel';
import { libraryAddress } from './shelfFilter';

const PANEL_NAME = 'grownups';

export interface GrownUpsProps {
  /** Absent once the book has ended: its last page offers to read it again. */
  onRestart?: (() => void) | undefined;
  /** Absent where there are no saves to see. */
  onSaves?: (() => void) | undefined;
  children: ReactNode;
}

function Gate({ onRestart, onSaves, children, onClose }: GrownUpsProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  // After the panel is shown, which focuses its first control.
  useEffect(() => {
    const first = actions.current?.querySelector<HTMLElement>('button, a');
    (open ? first : back.current)?.focus();
  }, [open]);
  const leaveFor = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Panel title={t('grownups.title')} name={PANEL_NAME} onClose={onClose}>
      {open ? (
        <div key="actions" ref={actions} className="grownups">
          {onSaves && (
            <button type="button" onClick={leaveFor(onSaves)}>
              {t('saves.open')}
            </button>
          )}
          {onRestart && (
            <button type="button" className="quiet" onClick={leaveFor(onRestart)}>
              {t('reader.newGame')}
            </button>
          )}
          <a href={libraryAddress()}>{t('ending.library')}</a>
          {children}
        </div>
      ) : (
        <div key="gate" className="grownups">
          <p>{t('grownups.note')}</p>
          <button ref={back} type="button" onClick={onClose}>
            {t('grownups.back')}
          </button>
          <button type="button" className="quiet" onClick={() => setOpen(true)}>
            {t('grownups.confirm')}
          </button>
        </div>
      )}
    </Panel>
  );
}

export function GrownUps(props: GrownUpsProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="quiet grownups-open" onClick={() => setOpen(true)}>
        {t('grownups.title')}
      </button>
      {open && <Gate {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
