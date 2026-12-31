/**
 * A panel over the page: the whole height on a phone, a side of the screen where there is room.
 * The page behind stays where it was, and so does the focus once the panel is closed.
 */
import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

export interface PanelProps {
  title: ReactNode;
  /** The words of the button that closes it, when not the usual ones. */
  closeLabel?: ReactNode;
  onClose: () => void;
  /** Tells one panel from another to what looks for them in the page. */
  name?: string;
  children: ReactNode;
}

/**
 * The title bar stays at the top while the panel is scrolled: its height is kept as the scroll
 * padding of the panel, so that what takes the focus is brought below it. To be called once the
 * panel is shown: the bar is measured there and then, as a key may be pressed before the first
 * paint, and again whenever its height changes.
 */
function useRoomAtTheHead(
  panel: RefObject<HTMLDialogElement | null>,
  head: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const [scrolled, bar] = [panel.current, head.current];
    if (!scrolled || !bar) {
      return;
    }
    const makeRoom = () => {
      scrolled.style.scrollPaddingBlockStart = `${bar.offsetHeight}px`;
    };
    makeRoom();
    const observer = new ResizeObserver(makeRoom);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [panel, head]);
}

export function Panel({ title, closeLabel, onClose, name, children }: PanelProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const head = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { scrollX, scrollY } = window;
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (opener?.isConnected) {
        opener.focus({ preventScroll: true });
      }
      window.scrollTo(scrollX, scrollY);
    };
  }, []);
  // After the effect above: a dialog not yet shown has no height to measure.
  useRoomAtTheHead(dialog, head);

  return (
    <dialog
      ref={dialog}
      className="drawer"
      data-panel={name}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // A question asked over the panel is closed on its own.
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header ref={head} className="drawer-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>
          {closeLabel ?? t('panel.close')}
        </button>
      </header>
      {children}
    </dialog>
  );
}
