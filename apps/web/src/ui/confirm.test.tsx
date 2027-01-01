// @vitest-environment happy-dom
/** A question is not answered by the second press of the double tap that opened it. */
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { Confirm } from './Confirm';

/** The fake clock does not reach the time an event says it happened at. */
const at = (time: number, event: Event) =>
  Object.defineProperty(event, 'timeStamp', { value: time });

function asked() {
  const onKeep = vi.fn();
  const onYes = vi.fn();
  render(<Confirm keep="no" yes="yes" onKeep={onKeep} onYes={onYes} />);
  const keep = screen.getByRole('button', { name: 'no' });
  const yes = screen.getByRole('button', { name: 'yes' });
  /**
   * As a browser does it: the button pressed takes the focus unless the press is refused, and each
   * event carries the time of the input, which may be long before the page gets to it: `held` is
   * how long the button stays down, `late` how long the page is busy before it sees any of it.
   */
  const press = (pointerType: string, detail: number, { held = 0, late = 0 } = {}) => {
    const down = performance.now();
    vi.advanceTimersByTime(late);
    fireEvent(yes, at(down, createEvent.pointerDown(yes, { pointerType })));
    vi.advanceTimersByTime(held);
    if (fireEvent(yes, at(down + held, createEvent.mouseDown(yes, { detail })))) {
      yes.focus();
    }
    fireEvent(yes, at(down + held, createEvent.click(yes, { detail })));
  };
  return { onKeep, onYes, press, keep, yes };
}

describe('a question', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] });
    // An event that says it happened at zero is taken by React to say nothing.
    vi.advanceTimersByTime(1000);
  });
  afterEach(() => vi.useRealTimers());

  it.each(['mouse', 'touch', 'pen'])('is not answered by a second press (%s)', (pointer) => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(1000);

    press(pointer, 2);

    expect(onYes).not.toHaveBeenCalled();
  });

  // Not every browser counts two taps as one gesture, nor two clicks of a mouse that has moved.
  it.each([
    ['touch', 500],
    ['pen', 500],
    ['mouse', 300],
  ])('takes no %s in its first %i ms', (pointer, wait) => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(wait - 1);
    press(pointer, 1);
    expect(onYes).not.toHaveBeenCalled();

    vi.advanceTimersByTime(wait);
    press(pointer, 1);
    expect(onYes).toHaveBeenCalledOnce();
  });

  it.each([
    ['touch', 500],
    ['mouse', 300],
  ])('waits again after each %s it has ignored', (pointer, wait) => {
    const { onYes, press } = asked();
    // A browser counts up to three and then starts again from one.
    for (const count of [1, 2, 3, 1, 2]) {
      vi.advanceTimersByTime(wait - 100);
      press(pointer, count);
    }
    vi.advanceTimersByTime(wait - 1);
    press(pointer, 1);
    expect(onYes).not.toHaveBeenCalled();

    vi.advanceTimersByTime(wait);
    press(pointer, 1);
    expect(onYes).toHaveBeenCalledOnce();
  });

  // The second press of a double click that is slow to let go, with a mouse that has moved.
  it.each([
    ['mouse', 200, 400],
    ['touch', 436, 100],
  ])('judges a %s by when it was pressed, not let go (%i ms, held %i)', (pointer, after, held) => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(after);

    press(pointer, 1, { held });

    expect(onYes).not.toHaveBeenCalled();
  });

  // The page freezes, and gets to the second click long after it was made.
  it('judges a click by when it was made, not when the page got to it', () => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(150);

    press('mouse', 1, { late: 600 });

    expect(onYes).not.toHaveBeenCalled();
  });

  it('takes a press begun after the quiet, however long it is held', () => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(300);

    press('mouse', 1, { held: 400 });

    expect(onYes).toHaveBeenCalledOnce();
  });

  // A voice command or a switch may click with no press before it: the time of an older press, which
  // is over, is not the time of this one.
  it.each([
    ['refused', 'click'],
    ['that became a scroll', 'pointerCancel'],
  ] as const)('forgets a press %s once it is over', (_what, over) => {
    const { onYes, yes } = asked();
    const now = () => performance.now();
    fireEvent(yes, at(now(), createEvent.pointerDown(yes, { pointerType: 'touch' })));
    fireEvent(yes, at(now(), createEvent[over](yes, { detail: 1 })));
    expect(onYes).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    fireEvent(yes, at(now(), createEvent.click(yes, { detail: 1 })));

    expect(onYes).toHaveBeenCalledOnce();
  });

  it('takes a key at once', () => {
    const { onYes, yes } = asked();

    fireEvent.click(yes, { detail: 0 });

    expect(onYes).toHaveBeenCalledOnce();
  });

  it('opens with the focus on the safe answer', () => {
    const { keep } = asked();

    expect(document.activeElement).toBe(keep);
  });

  it.each([
    ['touch', 1],
    ['mouse', 1],
    ['mouse', 2],
  ])('keeps the focus on the safe answer after an ignored %s (count %i)', (pointer, count) => {
    const { press, keep } = asked();

    press(pointer, count);

    expect(document.activeElement).toBe(keep);
  });

  // A browser on a phone moves the focus before the click says it was too soon.
  it('brings the focus back where the press had already taken it', () => {
    const { keep, yes } = asked();

    yes.focus();
    fireEvent(yes, at(performance.now(), createEvent.pointerDown(yes, { pointerType: 'touch' })));
    fireEvent(yes, at(performance.now(), createEvent.click(yes, { detail: 1 })));

    expect(document.activeElement).toBe(keep);
  });

  // The mouse moves off the button before it is let go: there is no click to ignore.
  it('lets no early press without a click take the focus', () => {
    const { yes } = asked();

    expect(fireEvent.mouseDown(yes, { detail: 1 })).toBe(false);
    vi.advanceTimersByTime(300);
    expect(fireEvent.mouseDown(yes, { detail: 1 })).toBe(true);
  });
});
