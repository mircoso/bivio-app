/**
 * What is looked at between the build and the publication: that what has been decided of the books
 * from the moderation page (`books`, in the database) fits the books of this build. What would leave
 * a reader without a book stops it; what the author has still to do by hand is said.
 *
 *   node scripts/check-books.ts
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BookIndex, BookState } from '../src/books/shared.ts';
import { wrangler } from './wrangler.ts';

export interface Row {
  id: string;
  state: BookState;
}

export interface Found {
  /** Nothing is published while there is one. */
  problems: string[];
  /** What is left to do by hand. */
  notices: string[];
}

/** The id a folder that cannot be read stands for: its own, if it does not say one. */
const idOf = ({ id, folder }: BookIndex['broken'][number]) => id ?? folder;

/**
 * What the author can do about such a folder, when readers would lose a book by it. Withdrawing is
 * suggested only for a book the page of the site knows by this folder: with a repeated id it could
 * take from the readers the good one.
 */
function remedy(one: BookIndex['broken'][number], row: Row | undefined, repeated: boolean): string {
  if (repeated) {
    return (
      `Another folder has a book with the same id, "${idOf(one)}". Correct the folder or move it ` +
      'away.'
    );
  }
  if (row) {
    return (
      'Its book is published, and readers would lose it. Correct the folder, or withdraw the book ' +
      'from the moderation page.'
    );
  }
  // A folder of stories/ is for everyone without anything said of it: this build cannot tell a new
  // one from one that the site has.
  return (
    'If its book is already on the site, readers would lose it: correct the folder, or withdraw the ' +
    'book from the moderation page. If it was never on the site, correct the folder or move it away.'
  );
}

/**
 * A folder that cannot be read stops the publication if its book is for everyone. One that nobody but
 * the author has seen yet, or that has been withdrawn, is left out: a book being written is not to hold
 * back the others.
 */
function unreadable(
  one: BookIndex['broken'][number],
  row: Row | undefined,
  repeated: boolean,
): Found {
  const { folder, why, draft } = one;
  const isPublic = (row?.state ?? (draft ? 'waiting' : 'public')) === 'public';
  const said = `${draft ? 'drafts' : 'stories'}/${folder} cannot be read as a book. ${why}\n`;
  return isPublic
    ? { problems: [`${said}${remedy(one, row, repeated)}`], notices: [] }
    : {
        problems: [],
        notices: [`${said}It is left out, of the moderation page too, until it is corrected.`],
      };
}

export function compare({ books, broken }: BookIndex, rows: readonly Row[]): Found {
  const found: Found = { problems: [], notices: [] };
  const isOf = (one: BookIndex['broken'][number], row: Row) => idOf(one) === row.id;
  const isRepeated = (one: BookIndex['broken'][number]) =>
    books.some(({ id }) => id === idOf(one)) ||
    broken.filter((other) => idOf(other) === idOf(one)).length > 1;
  for (const one of broken) {
    const { problems, notices } = unreadable(
      one,
      rows.find((row) => isOf(one, row)),
      isRepeated(one),
    );
    found.problems.push(...problems);
    found.notices.push(...notices);
  }
  for (const { id, state } of rows.filter((row) => !broken.some((one) => isOf(one, row)))) {
    const book = books.find((one) => one.id === id);
    if (!book && state === 'public') {
      found.problems.push(
        `"${id}" is published and is not among the books of this version: readers would lose it. Put ` +
          'its folder back, or withdraw it from the moderation page first.',
      );
    } else if (!book) {
      found.notices.push(
        `"${id}" was withdrawn from the moderation page and is in no folder any more. Do not give its ` +
          'name to another book: it would be found as this one was left.',
      );
    } else if (state === 'public' && book.draft && !book.draft.ready) {
      found.problems.push(
        `"${id}" is published and no longer passes its checks: readers would lose it. Correct it, ` +
          'or withdraw it from the moderation page.',
      );
    } else if (state === 'public' && book.draft) {
      found.notices.push(
        `"${id}" is published and still in drafts/: each reading of it asks the server for every ` +
          'file. Move its folder to stories/, and publish again.',
      );
    } else if (state === 'waiting' && !book.draft) {
      found.notices.push(
        `"${id}" is withdrawn and still in stories/: whoever knows the addresses of its files can ` +
          'read them. Move its folder to drafts/, and publish again.',
      );
    }
  }
  return found;
}

/** `ask` gives what `wrangler d1 execute --json` writes for a query. */
export async function check(
  index: BookIndex,
  ask: (sql: string) => Promise<string>,
): Promise<Found> {
  let output: string;
  try {
    output = await ask('SELECT id, state FROM books ORDER BY id');
  } catch (error) {
    const { stdout = '', stderr = '', message } = error as Error & Record<string, string>;
    const said = `${stdout}\n${stderr}\n${message}`;
    return {
      problems: [
        /no such table/.test(said)
          ? 'The database has no table of the books yet. Apply the migrations with ' +
            '"npx wrangler d1 migrations apply bivio --remote", in apps/web, then publish again.'
          : `What has been decided of the books could not be read:\n${said.trim()}`,
      ],
      notices: [],
    };
  }
  const [result] = JSON.parse(output.slice(output.indexOf('['))) as { results: Row[] }[];
  return compare(index, result?.results ?? []);
}

const real = (path: string) => realpathSync.native(path);
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const built = new URL('../dist/new-books/index.json', import.meta.url);
  const config = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
  const { problems, notices } = await check(
    JSON.parse(readFileSync(built, 'utf8')) as BookIndex,
    (sql) =>
      wrangler(
        [
          'd1',
          'execute',
          'DB',
          '--remote',
          '--config',
          config,
          '--command',
          sql,
          '--json',
          '--yes',
        ],
        { timeout: 60_000 },
      ),
  );
  notices.forEach((notice) => console.warn(`To do: ${notice}`));
  if (problems.length > 0) {
    console.error(`Nothing was published.\n${problems.join('\n')}`);
    process.exit(1);
  }
}
