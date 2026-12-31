/**
 * Asks before something is given up. The safe answer comes first. Without words of its own it
 * asks about starting the book again.
 */
import { useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

export interface ConfirmProps {
  title?: string;
  body?: string;
  keep?: string;
  yes?: string;
  onKeep: () => void;
  onYes: () => void;
}

export function Confirm({ title, body, keep, yes, onKeep, onYes }: ConfirmProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // A layout effect, so that the dialog is closed while it is still in the page: closing it,
  // rather than only removing it, gives the focus back to where it was.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="panel question"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onKeep();
      }}
    >
      <h2 id={titleId}>{title ?? t('confirm.title')}</h2>
      <p>{body ?? t('confirm.body')}</p>
      <div className="row">
        <button type="button" onClick={onKeep}>
          {keep ?? t('confirm.no')}
        </button>
        <button type="button" className="quiet" onClick={onYes}>
          {yes ?? t('confirm.yes')}
        </button>
      </div>
    </dialog>
  );
}
