/**
 * The invitation to donate: once a day at most, and never again once the reader says so. Where the
 * browser keeps nothing, once in a visit.
 */

export interface Donation {
  /** Whether the invitation may be shown now. */
  due: () => boolean;
  /** It has been shown. */
  shown: () => void;
  /** The reader does not want to be asked again on this device. */
  never: () => void;
}

export interface DonationEnvironment {
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: () => Date;
}

const KEY = 'bivio.donate';
const NEVER = 'never';

/** Whether the device keeps that the reader never wants to be asked for a donation. */
export function donationRefused(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(KEY) === NEVER;
  } catch {
    return false;
  }
}

export function createDonation({ storage, now = () => new Date() }: DonationEnvironment): Donation {
  /** What was last marked here, and whether the device has it. */
  let marked: string | null = null;
  let kept = true;

  /** The day where the reader is. */
  const today = () => {
    const date = now();
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  };

  /** Another window may have written since. */
  const stored = () => {
    try {
      return storage?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
  };

  const mark = () => (marked === NEVER ? NEVER : (stored() ?? marked));

  const write = (value: string) => {
    marked = value;
    try {
      storage?.setItem(KEY, value);
      kept = storage !== null;
    } catch {
      kept = false;
    }
  };

  return {
    due() {
      if (!kept && marked !== null) {
        return false;
      }
      const last = mark();
      return last !== NEVER && last !== today();
    },
    shown() {
      if (mark() !== NEVER) {
        write(today());
      }
    },
    never: () => write(NEVER),
  };
}
