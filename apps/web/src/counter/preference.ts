/** Whether the reader, or their browser, lets the visits be counted. */

const KEY = 'bivio.uncounted';

/** What is read of the browser to know it. */
export interface RefusingWindow {
  navigator: { onLine?: boolean; doNotTrack?: string | null; globalPrivacyControl?: boolean };
  /** Where older Safari and Internet Explorer said it. */
  doNotTrack?: string;
}

export interface Preference {
  /** The browser asks not to be tracked. */
  browserRefuses: () => boolean;
  /** The reader has asked not to be counted. */
  excluded: () => boolean;
  exclude: (value: boolean) => void;
  /** Whether what the reader chooses is kept on the device, for the next time too. */
  lasting: () => boolean;
}

export function createPreference(
  window: RefusingWindow,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): Preference {
  /** What was chosen here, and whether the device has it. */
  let chosen = false;
  let kept = storage !== null;

  const excluded = () => {
    if (kept) {
      try {
        // Another window may have changed it since.
        return storage?.getItem(KEY) === 'yes';
      } catch {
        kept = false;
      }
    }
    return chosen;
  };

  return {
    browserRefuses() {
      const { doNotTrack, globalPrivacyControl } = window.navigator;
      return (
        globalPrivacyControl === true ||
        [doNotTrack, window.doNotTrack].some((value) => value === '1' || value === 'yes')
      );
    },
    excluded,
    exclude(value) {
      chosen = value;
      try {
        if (value) {
          storage?.setItem(KEY, 'yes');
        } else {
          storage?.removeItem(KEY);
        }
        kept = storage !== null;
      } catch {
        kept = false;
      }
    },
    lasting() {
      // Reading tells a storage that is blocked from one that is there.
      excluded();
      return kept;
    },
  };
}
