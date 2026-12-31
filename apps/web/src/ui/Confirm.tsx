/**
 * Asks before something is given up. The safe answer comes first. Without words of its own it
 * asks about starting the book again. With `other` there are two ways to say yes, one under the
 * other: `yes` is then the one that stands out.
 *
 * A question comes up where the reader has just pressed, so the second press of a double tap would
 * answer it unread. A browser counts it in the click (`detail`), which is enough for a mouse; not
 * every browser counts taps, so a finger or a pen is also given a moment before it is heard. Keys
 * are not held back: the focus is on the safe answer.
 */
import { useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** How long after a question appears a tap may still belong to the one that opened it. */
const DOUBLE_TAP_MS = 500;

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
  const openedAt = useRef(0);
  const byMouse = useRef(true);

  // A layout effect, so that the dialog is closed while it is still in the page: closing it,
  // rather than only removing it, gives the focus back to where it was.
  useLayoutEffect(() => {
    const element = dialog.current;
    openedAt.current = performance.now();
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="panel question"
      aria-labelledby={titleId}
      onPointerDownCapture={(event) => {
        byMouse.current = event.pointerType === 'mouse';
      }}
      onClickCapture={(event) => {
        // A key gives a click with no count.
        const tooSoon = !byMouse.current && performance.now() - openedAt.current < DOUBLE_TAP_MS;
        if (event.detail > 1 || (event.detail === 1 && tooSoon)) {
          event.preventDefault();
          event.stopPropagation();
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
        <button type="button" className={other && 'quiet'} onClick={onKeep}>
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
