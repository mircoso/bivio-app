/**
 * What is taken of what a reader sends: exactly the fields of a submission, each within its limits.
 * Texts stay texts, markup included, since the app never reads them as anything else; only what
 * would upset a page or a terminal, or hide in them, is taken out.
 */
import { z } from 'zod';
import { LIMITS, type Submission } from '../src/opinions/contract';

/** Control characters, the line feed and the tab aside. */
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * What is there and cannot be seen, or turns the direction of a text round. A text keeps the two
 * joiners that emojis and some writings are made with.
 */
const HIDDEN = /(?![\u200c\u200d])[\p{Cf}\u115f\u1160\u3164\uffa0]/gu;

/** More marks than a writing puts on one letter cover what is above and below. */
const PILED = /(\p{M}{4})\p{M}+/gu;

const lines = (text: string) =>
  text
    .normalize('NFC')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(CONTROLS, '')
    .replace(HIDDEN, '')
    .replace(PILED, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * A name is only made plain: what may not be in it is refused (`names.ts`), never taken out, which
 * would make another name of it.
 */
const plainName = (name: string) =>
  name
    .normalize('NFKC')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();

const written = (clean: (text: string) => string, max: number, needs: RegExp) =>
  z.string().transform(clean).pipe(z.string().min(1).max(max).regex(needs));

const common = {
  // Something to read: a sign or an emoji is enough.
  text: written(lines, LIMITS.text, /[\p{L}\p{N}\p{P}\p{S}]/u),
  name: written(plainName, LIMITS.name, /[\p{L}\p{N}]/u),
  language: z
    .string()
    .max(35)
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/),
  spoiler: z.boolean().default(false),
  // Asked for by the server (`api.ts`), which says so apart from what is wrong in the rest.
  adult: z.boolean().optional(),
  extra: z.string().optional(),
};

const submission = z.discriminatedUnion('kind', [
  z.strictObject({ ...common, kind: z.literal('review'), stars: z.int().min(1).max(5) }),
  z.strictObject({ ...common, kind: z.literal('post') }),
  z.strictObject({ ...common, kind: z.literal('reply'), parent: z.int().positive() }),
]);

/** Null when it is not a submission. */
export function readSubmission(value: unknown): Submission | null {
  const read = submission.safeParse(value);
  if (!read.success) {
    return null;
  }
  const { extra, ...rest } = read.data;
  // Kept only when something is in it, for who reads it to tell.
  return extra ? { ...rest, extra } : rest;
}
