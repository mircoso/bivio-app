/**
 * For what comes up where the reader has just pressed: the presses that follow the one that opened
 * it would answer it unread. A browser counts them in the click (`detail`), but not every browser
 * counts taps, it starts again after three, and two clicks of a mouse that has moved are each the
 * first. So a pointer is heard only after a quiet moment, which starts again with every press that
 * is refused. A press is judged by when it began, as the input says: not by when the button was let
 * go, nor by when a busy page got to it. Keys are not held back.
 */
import { useState, type MouseEvent, type PointerEvent } from 'react';

/**
 * How long it stays deaf to a pointer after it appears, or after a press it has refused: the second
 * press of a double tap comes within this. A mouse is aimed, and waits less.
 */
const QUIET_MS = { mouse: 300, touch: 500 };

function quietMoment() {
  let since = 0;
  let wait = QUIET_MS.mouse;
  /** When the pointer now pressing went down. */
  let pressedAt: number | null = null;

  /** A key gives a click with no count: only a pointer is refused. */
  const tooSoon = ({ detail, timeStamp }: MouseEvent) =>
    detail > 1 || (detail === 1 && (pressedAt ?? timeStamp) - since < wait);

  return {
    /** What is to be read has just come up. */
    begin: () => {
      since = performance.now();
    },
    pointerDown: ({ pointerType, timeStamp }: PointerEvent) => {
      wait = pointerType === 'mouse' ? QUIET_MS.mouse : QUIET_MS.touch;
      pressedAt = timeStamp;
    },
    /** A press that becomes a scroll ends without a click. */
    pointerCancel: () => {
      pressedAt = null;
    },
    /** A button takes the focus as it is pressed, also when no click follows. */
    mouseDown: (event: MouseEvent) => {
      if (tooSoon(event)) {
        event.preventDefault();
      }
    },
    /** Whether the click is refused. */
    click: (event: MouseEvent): boolean => {
      const refused = tooSoon(event);
      if (refused) {
        event.preventDefault();
        event.stopPropagation();
        since = performance.now();
      }
      pressedAt = null;
      return refused;
    },
  };
}

export type QuietMoment = ReturnType<typeof quietMoment>;

/** One for as long as the component lasts. Its handlers go on the element, in the capture phase. */
export const useQuietMoment = (): QuietMoment => useState(quietMoment)[0];
