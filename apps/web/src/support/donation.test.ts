import { describe, expect, it, vi } from 'vitest';
import { createDonation } from './donation';

function kept() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const on = (day: number, hour = 12) => new Date(2026, 11, day, hour);

describe('when the invitation to donate is due', () => {
  it('is due until shown, and then not again until the next day', () => {
    let now = on(30, 9);
    const storage = kept();
    const donation = createDonation({ storage, now: () => now });
    expect(donation.due()).toBe(true);

    donation.shown();

    expect(donation.due()).toBe(false);
    now = on(30, 23);
    expect(createDonation({ storage, now: () => now }).due()).toBe(false);
    now = on(31, 0);
    expect(donation.due()).toBe(true);
  });

  it('is never due again once the reader says so, on this device', () => {
    let now = on(30);
    const storage = kept();
    const donation = createDonation({ storage, now: () => now });

    donation.shown();
    donation.never();
    now = on(31);

    expect(donation.due()).toBe(false);
    expect(createDonation({ storage, now: () => now }).due()).toBe(false);
    // A window that shows it late does not undo the choice.
    createDonation({ storage, now: () => now }).shown();
    expect(createDonation({ storage, now: () => on(1) }).due()).toBe(false);
  });

  it.each([
    ['there is no storage', null],
    [
      'the storage throws',
      {
        getItem: () => {
          throw new DOMException('no', 'SecurityError');
        },
        setItem: () => {
          throw new DOMException('no', 'SecurityError');
        },
      },
    ],
    [
      'the storage is full',
      {
        getItem: () => null,
        setItem: vi.fn(() => {
          throw new DOMException('full', 'QuotaExceededError');
        }),
      },
    ],
  ])('is shown at most once a visit where %s', (_case, storage) => {
    let now = on(30);
    const donation = createDonation({ storage, now: () => now });
    expect(donation.due()).toBe(true);

    donation.shown();
    now = on(31);

    expect(donation.due()).toBe(false);
  });
});
