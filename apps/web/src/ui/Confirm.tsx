/**
 * Asks before something is given up. The safe answer comes first. Without words of its own it
 * asks about starting the book again. With `other` there are two ways to say yes, one under the
 * other: `yes` is then the one that stands out.
 *
 * A question comes up where the reader has just pressed, so the presses that follow the one that
 * opened it would answer it unread. A browser counts them in the click (`detail`), but not every
 * browser counts taps, it starts again after three, and two clicks of a mouse that has moved are
 * each the first. So a pointer is heard only after a quiet moment, which starts again with every
 * press that is refused. A press is judged by when it began, as the input says: not by when the
 * button was let go, nor by when a busy page got to it. Keys are not held back: the focus is on the safe answer, when the
 * question comes up and after a refused press.
 */
import { useId, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * How long a question stays deaf to a pointer after it appears, or after a press it has refused:
 * the second press of a double tap comes within this. A mouse is aimed, and waits less.
 */
const QUIET_MS = { mouse: 300, touch: 500 };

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
  const quietSince = useRef(0);
  const quietFor = useRef(QUIET_MS.mouse);
  /** When the pointer now pressing went down. */
  const pressedAt = useRef<number | null>(null);

  /** A key gives a click with no count: only a pointer is refused. */
  const tooSoon = ({ detail, timeStamp }: MouseEvent) =>
    detail > 1 ||
    (detail === 1 && (pressedAt.current ?? timeStamp) - quietSince.current < quietFor.current);

  // A layout effect, so that the dialog is closed while it is still in the page: closing it,
  // rather than only removing it, gives the focus back to where it was.
  useLayoutEffect(() => {
    const element = dialog.current;
    quietSince.current = performance.now();
    element?.showModal();
    safe.current?.focus();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="panel question"
      aria-labelledby={titleId}
      onPointerDownCapture={(event) => {
        quietFor.current = event.pointerType === 'mouse' ? QUIET_MS.mouse : QUIET_MS.touch;
        pressedAt.current = event.timeStamp;
      }}
      // A button takes the focus as it is pressed, also when no click follows.
      onMouseDownCapture={(event) => {
        if (tooSoon(event)) {
          event.preventDefault();
        }
      }}
      onClickCapture={(event) => {
        if (tooSoon(event)) {
          event.preventDefault();
          event.stopPropagation();
          quietSince.current = performance.now();
          safe.current?.focus();
        }
        pressedAt.current = null;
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
