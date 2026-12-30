/** What a book for a reader who is learning to read owes them. */
import { localeSchema, type Section, type Story } from '../schema';
import { finding, type CheckFinding } from './findings';
import { keysOf } from './texts';

/** In a book in capitals: the letters of a word, and the characters of a choice and of a line. */
export const BEGINNER_WORD_LETTERS = 14;
export const BEGINNER_LABEL_CHARS = 40;
export const BEGINNER_LINE_CHARS = 160;

/** Those of a way to take, which is read on a button. */
const LABEL = /\.choices\.\d+\.(textKey|lockedTextKey)$/;

const longestWord = (text: string) =>
  Math.max(0, ...text.split(/[^\p{L}\p{M}]+/u).map((word) => [...word].length));

export function lettersFindings(
  story: Story,
  locales: Readonly<Record<string, unknown>>,
): CheckFinding[] {
  if (story.letters !== 'capitals') {
    return [];
  }
  const findings: CheckFinding[] = [];
  const told = (code: 'long-word' | 'long-line', key: string, length: number, max: number) =>
    finding(code, key, { length: String(length), max: String(max) });
  for (const [language, document] of Object.entries(locales)) {
    const texts = localeSchema.safeParse(document);
    if (!texts.success) {
      continue;
    }
    for (const [key, path] of keysOf(story)) {
      const text = texts.data[key];
      // The alternative of a picture is heard, not read.
      if (text === undefined || path.endsWith('.altKey')) {
        continue;
      }
      const word = longestWord(text);
      if (word > BEGINNER_WORD_LETTERS) {
        const found = told('long-word', key, word, BEGINNER_WORD_LETTERS);
        findings.push({ ...found, location: { language, path: key } });
      }
      const max = LABEL.test(path) ? BEGINNER_LABEL_CHARS : BEGINNER_LINE_CHARS;
      const line = Math.max(0, ...text.split('\n').map((one) => one.length));
      if (line > max) {
        const found = told('long-line', key, line, max);
        findings.push({ ...found, location: { language, path: key } });
      }
    }
  }
  return findings;
}

/** The longest text of a page, in characters, that a beginning reader is asked to get through. */
export const BEGINNER_PAGE_CHARS = 280;

/**
 * The most a page can show: the text that is always there and the longest of the conditional parts,
 * which mostly stand for one another.
 */
function longestText(section: Section, texts: Readonly<Record<string, string>>): number {
  const length = (key: string) => texts[key]?.length ?? 0;
  if (!section.body) {
    return length(section.textKey ?? '');
  }
  const fixed = section.body.filter((part) => !part.when);
  const parts = section.body.filter((part) => part.when);
  return (
    fixed.reduce((sum, part) => sum + length(part.textKey), 0) +
    Math.max(0, ...parts.map((part) => length(part.textKey)))
  );
}

export function layoutFindings(
  story: Story,
  locales: Readonly<Record<string, unknown>>,
): CheckFinding[] {
  if (story.layout !== 'picture') {
    return [];
  }
  const findings = Object.entries(story.sections).flatMap(([name, section]) =>
    section.image ? [] : [finding('missing-picture', `sections.${name}.image`)],
  );
  for (const [language, document] of Object.entries(locales)) {
    // A locale that cannot be read is reported elsewhere.
    const texts = localeSchema.safeParse(document);
    if (!texts.success) {
      continue;
    }
    for (const [name, section] of Object.entries(story.sections)) {
      const length = longestText(section, texts.data);
      if (length > BEGINNER_PAGE_CHARS) {
        const details = { length: String(length), max: String(BEGINNER_PAGE_CHARS) };
        findings.push(finding('long-page', `sections.${name}`, details, language));
      }
    }
  }
  return findings;
}
