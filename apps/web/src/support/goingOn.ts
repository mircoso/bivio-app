/**
 * What a page tells the one that is loaded in its place, when the app itself loads it: that the same
 * visit goes on, and what the reader chose in it that a device which keeps nothing would forget. It
 * is left in the state of the address, which outlives the page and is allowed where storage is not.
 */
const KEY = 'bivio.goesOn';

export interface Word {
  /** The language of the interface. */
  language: string;
  /** The reader has asked not to be counted, and the device has not kept it. */
  uncounted: boolean;
  /** The invitation to donate is not to be made again. */
  invited: boolean;
  /** The reader was using a mouse or a finger: the focus is not drawn, as in a page that stays. */
  pointed: boolean;
}

/** Any script of the page can write there: what is not a whole word is no word at all. */
function isWord(left: unknown): left is Word {
  if (typeof left !== 'object' || left === null) {
    return false;
  }
  const { language, uncounted, invited, pointed } = left as Partial<Record<keyof Word, unknown>>;
  return (
    typeof language === 'string' &&
    [uncounted, invited, pointed].every((answer) => typeof answer === 'boolean')
  );
}

export const leaveWord = (word: Word) => window.history.replaceState({ [KEY]: word }, '');

/** Takes what was left, if anything: a page loaded again by the reader is another visit. */
export function takeWord(): Word | null {
  const state: unknown = window.history.state;
  if (typeof state !== 'object' || state === null || !(KEY in state)) {
    return null;
  }
  window.history.replaceState(null, '');
  const left = state[KEY];
  return isWord(left) ? left : null;
}
