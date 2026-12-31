/**
 * What the moderation page and the server say to each other, and how what a reader wrote is shown
 * to who judges it. It imports only types, so that Node can run it as it is for the moderation
 * command.
 */
import type { Kind } from './contract';

/** What can be done to a contribution. */
export type Action = 'approve' | 'reject' | 'remove' | 'spoiler';

/** What is asked for one contribution; `off` takes the mark of a spoiler back. */
export interface Asked {
  action: Action;
  off?: boolean;
}

/** A contribution as who moderates sees it. */
export interface Judged {
  id: number;
  book: string;
  kind: Kind;
  /** Of a review only. */
  stars?: number;
  language: string;
  /** When it was sent. */
  sent: string;
  name: string;
  text: string;
  spoiler: boolean;
  /** The codes of what is not plain ASCII in the name. */
  unusual?: string;
  /** The name is close to one kept aside. */
  likeAuthor: boolean;
  /** The message a reply answers; without words when it has been taken down. */
  parent?: { name: string; text: string; shown: boolean };
}

export interface ModerationList {
  items: Judged[];
  /** There are more than were given. */
  more: boolean;
}

/** Why the server did not do what was asked. */
export type ModerationError =
  'origin' | 'type' | 'large' | 'invalid' | 'credentials' | 'limited' | 'unchanged' | 'unready';

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;
/** What is there and cannot be seen; the joiners and selectors of an emoji aside. */
const UNSEEN =
  /(?<!\p{Extended_Pictographic}\p{Emoji_Modifier}?\ufe0f?)\u200d|(?!\u200d|\ufe0f)[\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu;

const code = (character: string) =>
  `<U+${(character.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, '0')}>`;

/**
 * What a reader wrote, with nothing that a terminal would obey, and with what would not be seen
 * shown as its code, for who reads it to judge.
 */
export const visible = (text: string) => text.replace(CONTROLS, ' ').replace(UNSEEN, code);
