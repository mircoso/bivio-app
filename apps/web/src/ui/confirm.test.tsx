// @vitest-environment happy-dom
/** A question is not answered by the second press of the double tap that opened it. */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { Confirm } from './Confirm';

function asked() {
  const onKeep = vi.fn();
  const onYes = vi.fn();
  render(<Confirm keep="no" yes="yes" onKeep={onKeep} onYes={onYes} />);
  const yes = screen.getByRole('button', { name: 'yes' });
  const press = (pointerType: string, detail: number) => {
    fireEvent.pointerDown(yes, { pointerType });
    fireEvent.click(yes, { detail });
  };
  return { onKeep, onYes, press };
}

describe('a question', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => vi.useRealTimers());

  it.each(['mouse', 'touch', 'pen'])('is not answered by a second press (%s)', (pointer) => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(1000);

    press(pointer, 2);

    expect(onYes).not.toHaveBeenCalled();
  });

  // Not every browser counts two taps as one gesture.
  it('takes no tap in its first half second', () => {
    const { onYes, press } = asked();
    vi.advanceTimersByTime(499);
    press('touch', 1);
    expect(onYes).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    press('touch', 1);
    expect(onYes).toHaveBeenCalledOnce();
  });

  it('takes a click of the mouse and a key at once', () => {
    const { onYes, press } = asked();

    press('mouse', 1);
    fireEvent.click(screen.getByRole('button', { name: 'yes' }), { detail: 0 });

    expect(onYes).toHaveBeenCalledTimes(2);
  });
});
