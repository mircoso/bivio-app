/** What `checkStory` reports: structured data, so that each consumer words it in its own way. */

const LEVELS = {
  'invalid-story': 'error',
  'unsupported-format-version': 'error',
  'invalid-locale': 'error',
  'invalid-language': 'error',
  'missing-base-locale': 'error',
  'broken-reference': 'error',
  'duplicate-name': 'error',
  'duplicate-key': 'error',
  'section-text': 'error',
  'missing-declaration': 'error',
  'section-without-chapter': 'error',
  'chapter-start': 'error',
  'chapter-way-back': 'error',
  'chapter-side-entry': 'error',
  'first-chapter-carries': 'error',
  'visited-not-before': 'error',
  'visited-not-carried-through': 'error',
  'unreachable-section': 'error',
  'no-way-to-ending': 'error',
  'no-open-choice': 'error',
  'missing-text-key': 'error',
  'unused-text-key': 'error',
  'unused-sound': 'warning',
  'blank-text': 'error',
  'key-set-mismatch': 'error',
  'undeclared-placeholder': 'error',
  'placeholder-not-filled': 'error',
  'variable-never-set': 'error',
  'impossible-interval': 'error',
  'impossible-quantity': 'error',
  'low-contrast': 'error',
  'trigger-not-restoring': 'error',
  'trigger-to-combat': 'error',
  'threshold-never-reached': 'error',
  'point-outside-map': 'error',
  'map-picture-proportions': 'error',
  'map-picture-unmeasured': 'warning',
  'section-in-two-points': 'error',
  'way-to-itself': 'error',
  'duplicate-way': 'error',
  'first-visit-in-map': 'error',
  'ambiguous-way': 'warning',
  'way-outside-map': 'error',
  'way-leaves-areas': 'warning',
  'area-outside-map': 'error',
  'section-in-two-areas': 'error',
  'point-outside-areas': 'error',
  'point-not-uncovered': 'error',
  'area-never-discovered': 'error',
  'areas-overlap': 'warning',
  'missing-picture': 'error',
  'no-audience': 'warning',
  'long-page': 'warning',
  'long-word': 'warning',
  'long-line': 'warning',
  'reading-time': 'warning',
  'missing-image': 'error',
  'unsupported-image-type': 'error',
  'empty-image': 'error',
  'image-too-large': 'error',
  'unused-image': 'warning',
  'heavy-pictures': 'warning',
  'unused-declaration': 'warning',
  'open-choice-unverified': 'warning',
  'chapter-never-entered': 'error',
  'not-carried': 'error',
  'may-not-be-carried': 'warning',
  'impossible-step': 'error',
  'section-never-entered': 'error',
  'choice-never-available': 'error',
  'text-never-read': 'warning',
  'soft-lock': 'error',
  'exploration-incomplete': 'warning',
  'invalid-walkthroughs': 'error',
  'walkthrough-failed': 'error',
} as const;

export type CheckCode = keyof typeof LEVELS;
export type CheckLevel = (typeof LEVELS)[CheckCode];

export interface CheckLocation {
  /** The locale file concerned; absent for the story structure. */
  language?: string;
  /** The other file concerned, when it is neither the story nor a locale. */
  file?: string;
  /** Dotted path in the document, or the text key in a locale. Empty for the whole document. */
  path: string;
}

export interface CheckFinding {
  code: CheckCode;
  level: CheckLevel;
  location: CheckLocation;
  details: Record<string, string>;
}

export function finding(
  code: CheckCode,
  path: string,
  details: Record<string, string> = {},
  language?: string,
): CheckFinding {
  const location = language === undefined ? { path } : { language, path };
  return { code, level: LEVELS[code], location, details };
}
