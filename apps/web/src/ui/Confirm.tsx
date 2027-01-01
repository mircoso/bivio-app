/**
 * Asks before something is given up. The safe answer comes first. Without words of its own it
 * asks about starting the book again. With `other` there are two ways to say yes, one under the
 * other: `yes` is then the one that stands out.
 *
 * A question comes up where the reader has just pressed: it is deaf to a pointer for a moment (see
 * `quiet.ts`). Keys are heard at once: the focus is on the safe answer, when the question comes up
 * and after a refused press.
 */
import { useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuietMoment } from './quiet';

export interface ConfirmProps {
  title?: string;
  body?: string;
  keep?: string | undefined;
  yes?: string;
  other?: { label: string; onPress: () => void } | undefined;
  onKeep: () => void;
  onYes: () => void;
}

export function Confirm(props: ConfirmProps) {
  const { title, body, keep, yes, other, onKeep, onYes } = props;
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const safe = useRef<HTMLButtonElement>(null);
  const quiet = useQuietMoment();

  // A layout effect, so that the dialog is closed while it is still in the page: closing it,
  // rather than only removing it, gives the focus back to where it was.
  useLayoutEffect(() => {
    const element = dialog.current;
    quiet.begin();
    element?.showModal();
    safe.current?.focus();
    return () => element?.close();
  }, [quiet]);

  return (
    <dialog
      ref={dialog}
      className="panel question"
      aria-labelledby={titleId}
      onPointerDownCapture={quiet.pointerDown}
      onPointerCancelCapture={quiet.pointerCancel}
      onMouseDownCapture={quiet.mouseDown}
      onClickCapture={(event) => {
        if (quiet.click(event)) {
          safe.current?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onKeep();
      }}
    >
      <h2 id={titleId}>{title ?? t('confirm.title')}</h2>
      <p>{body ?? t('confirm.body')}</p>
      <div className={other ? 'row stacked' : 'row'}>
        <button ref={safe} type="button" className={other && 'quiet'} onClick={onKeep}>
          {keep ?? t('confirm.no')}
        </button>
        <button type="button" className={other ? undefined : 'quiet'} onClick={onYes}>
          {yes ?? t('confirm.yes')}
        </button>
        {other && (
          <button type="button" className="quiet" onClick={other.onPress}>
            {other.label}
          </button>
        )}
      </div>
    </dialog>
  );
}
