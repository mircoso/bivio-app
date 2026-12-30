/**
 * What a reading of a book comes to: the words of the pages and of the ways shown along its
 * walkthroughs, at the pace of the reader it is for. An estimate: it takes the walkthroughs for
 * typical readings, and says nothing of the time taken to choose.
 */
import { localeSchema, type Story } from '../schema';
import { finding, type CheckFinding } from './findings';

export interface Reading {
  /** The words of the walkthrough in the middle, by number of words. */
  words: number;
  minutes: number;
  wordsPerMinute: number;
}

/** A declared time this many times the estimate, or this many times less, is told. */
const FAR = 2;

function pace({ letters, layout, audience }: Story): number {
  const age = audience?.minAge ?? Number.POSITIVE_INFINITY;
  if (letters === 'capitals' || layout === 'picture' || age <= 8) {
    return 60;
  }
  return age <= 12 ? 130 : 200;
}

export function readingTime(
  story: Story,
  locales: Readonly<Record<string, unknown>>,
  read: readonly string[][],
): { reading: Reading | null; findings: CheckFinding[] } {
  const texts = localeSchema.safeParse(locales[story.baseLanguage]);
  if (!texts.success || read.length === 0) {
    return { reading: null, findings: [] };
  }
  const count = (keys: readonly string[]) =>
    keys.reduce((sum, key) => sum + (texts.data[key]?.match(/\S+/g)?.length ?? 0), 0);
  const totals = read.map(count).sort((a, b) => a - b);
  const words = totals[Math.floor(totals.length / 2)] as number;
  const wordsPerMinute = pace(story);
  const minutes = Math.max(1, Math.round(words / wordsPerMinute));
  const declared = story.readingMinutes;
  const far = declared !== undefined && (declared * FAR < minutes || declared > minutes * FAR);
  const details = {
    declared: String(declared),
    estimate: String(minutes),
    wordsPerMinute: String(wordsPerMinute),
  };
  return {
    reading: { words, minutes, wordsPerMinute },
    findings: far ? [finding('reading-time', 'readingMinutes', details)] : [],
  };
}
