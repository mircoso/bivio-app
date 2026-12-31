/**
 * The moderation of the opinions, from the command line, with the author's own Cloudflare login:
 * there is no page or route that does it, and no password to keep.
 *
 *   node apps/web/scripts/moderate.ts <command> [id …] [--remote]
 *
 * It works on the local database unless `--remote` is given. It runs `wrangler d1 execute`; the
 * only values put into a query are the ids, read as positive whole numbers.
 */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { nameNotes } from '../worker/names.ts';

const USAGE = `Usage: node apps/web/scripts/moderate.ts <command> [id ...] [--remote]

  pending               list what waits to be read, the oldest first
  approve <id ...>      publish what waits
  reject  <id ...>      refuse what waits, erasing its text and name
  reject  --all         refuse all that waits, when it has been flooded
  remove  <id ...>      take down what is published or waiting, erasing its text and name; with a
                        post, its replies
  spoiler <id ...>      mark as giving the story away (--off takes the mark back)

It works on the local database; --remote works on the published one (wrangler login first).`;

type Command = 'pending' | 'approve' | 'reject' | 'remove' | 'spoiler';

export interface Asked {
  command: Command;
  ids: number[];
  remote: boolean;
  off: boolean;
  /** All that waits, instead of ids. */
  all?: true;
  /** Where the local database is, when not where `wrangler dev` keeps it. */
  state?: string;
}

/** Null when it cannot be understood: nothing is then done. */
export function readArguments(args: readonly string[]): Asked | null {
  const [command, ...rest] = args;
  const words: string[] = [];
  const asked = { remote: false, off: false, local: false, all: false };
  let state: string | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] as string;
    if (word === '--remote' || word === '--local' || word === '--off' || word === '--all') {
      asked[word.slice(2) as keyof typeof asked] = true;
    } else if (word === '--persist-to') {
      state = rest[(index += 1)];
      if (state === undefined) {
        return null;
      }
    } else {
      words.push(word);
    }
  }
  const known = ['pending', 'approve', 'reject', 'remove', 'spoiler'].includes(command ?? '');
  const ids = words.map((word) => (/^[1-9]\d{0,14}$/.test(word) ? Number(word) : 0));
  if (
    !known ||
    ids.includes(0) ||
    // Ids are named for every command but the listing, and for what takes all that waits.
    (command === 'pending' || asked.all) !== (ids.length === 0) ||
    (asked.all && command !== 'reject') ||
    (asked.off && command !== 'spoiler') ||
    (asked.remote && (asked.local || state !== undefined))
  ) {
    return null;
  }
  return {
    command: command as Command,
    ids,
    remote: asked.remote,
    off: asked.off,
    ...(asked.all && { all: true }),
    ...(state !== undefined && { state }),
  };
}

const app = fileURLToPath(new URL('..', import.meta.url));

/** Runs `wrangler d1 …` on the database of the app, and gives what it wrote. */
export async function d1(
  subcommand: readonly string[],
  { remote, state }: Pick<Asked, 'remote' | 'state'>,
  options: readonly string[] = [],
): Promise<string> {
  const require = createRequire(import.meta.url);
  const wrangler = join(dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      wrangler,
      'd1',
      ...subcommand,
      'bivio',
      '--config',
      join(app, 'wrangler.jsonc'),
      remote ? '--remote' : '--local',
      ...(state === undefined ? [] : ['--persist-to', state]),
      ...options,
    ],
    {
      // No shell: nothing of what is passed is read as a command.
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true' },
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  return stdout;
}

async function query<Row>(asked: Asked, sql: string): Promise<Row[]> {
  const output = await d1(['execute'], asked, ['--command', sql, '--json', '--yes']);
  const [result] = JSON.parse(output.slice(output.indexOf('['))) as { results: Row[] }[];
  return result?.results ?? [];
}

interface Waiting {
  id: number;
  kind: string;
  book_id: string;
  parent_id: number | null;
  stars: number | null;
  text: string;
  name: string;
  language: string;
  spoiler: number;
  created_at: string;
}

// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;
/** What is there and cannot be seen; the joiners and selectors of an emoji aside. */
const UNSEEN =
  /(?<!\p{Extended_Pictographic}\p{Emoji_Modifier}?\ufe0f?)\u200d|(?!\u200d|\ufe0f)[\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu;

const code = (character: string) =>
  `<U+${(character.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, '0')}>`;

/**
 * What a reader wrote is printed, never obeyed by the terminal it is printed in; what would not be
 * seen is shown as its code, for who reads it to judge.
 */
const printable = (text: string) => text.replace(CONTROLS, ' ').replace(UNSEEN, code);

function described(one: Waiting): string {
  const head = [
    `#${one.id}`,
    one.kind,
    one.book_id,
    ...(one.stars === null ? [] : [`${one.stars}/5`]),
    one.language,
    one.created_at.slice(0, 16).replace('T', ' '),
    ...(one.parent_id === null ? [] : [`(reply to #${one.parent_id})`]),
    ...(one.spoiler === 1 ? ['[spoiler]'] : []),
  ];
  const [first, ...more] = printable(one.text).split('\n');
  // Above the name, where nothing a reader wrote can come before it.
  const notes = nameNotes(one.name, process.env.RESERVED_NAMES);
  return [
    head.join('  '),
    ...(notes.length > 0 ? [`  ! ${notes.join(' · ')}`] : []),
    `  ${printable(one.name).replaceAll('\n', ' ')}: ${first}`,
    ...more.map((line) => `    ${line}`),
  ].join('\n');
}

/** What each command changes, from which state, and how it says it. */
const CHANGES = {
  approve: {
    set: "status = 'approved'",
    // A reply to a post that is not shown would never appear.
    from: "status = 'pending' AND (parent_id IS NULL OR parent_id IN (SELECT id FROM opinions WHERE status = 'approved'))",
    done: 'Approved',
  },
  reject: {
    set: "status = 'rejected', text = '', name = ''",
    from: "status = 'pending'",
    done: 'Rejected and erased',
  },
  remove: {
    set: "status = 'removed', text = '', name = ''",
    from: "status IN ('pending', 'approved')",
    done: 'Removed and erased',
  },
  spoiler: {
    set: 'spoiler = 1',
    from: "status IN ('pending', 'approved')",
    done: 'Marked as a spoiler',
  },
} as const;

const listed = (ids: readonly number[]) => ids.map((id) => `#${id}`).join(', ');

async function moderate(asked: Asked): Promise<string> {
  if (asked.command === 'pending') {
    const waiting = await query<Waiting>(
      asked,
      "SELECT * FROM opinions WHERE status = 'pending' ORDER BY id LIMIT 100",
    );
    return waiting.length === 0
      ? 'Nothing is waiting.'
      : `${waiting.map(described).join('\n\n')}\n\n${waiting.length} waiting.`;
  }
  const change = CHANGES[asked.command];
  const set = asked.off ? 'spoiler = 0' : change.set;
  const done = asked.off ? 'No longer a spoiler' : change.done;
  const ids = asked.ids.join();
  // What hangs from a post goes with it when it is taken down.
  const which = asked.all
    ? '1'
    : asked.command === 'remove'
      ? `(id IN (${ids}) OR parent_id IN (${ids}))`
      : `id IN (${ids})`;
  const changed = (
    await query<{ id: number }>(
      asked,
      `UPDATE opinions SET ${set} WHERE ${which} AND ${change.from} RETURNING id`,
    )
  )
    .map(({ id }) => id)
    .sort((one, other) => one - other);
  if (asked.all) {
    return changed.length === 0
      ? 'Nothing is waiting.'
      : `${done}: ${changed.length} contribution${changed.length === 1 ? '' : 's'}.`;
  }
  const left = asked.ids.filter((id) => !changed.includes(id));
  const why = {
    approve: 'no such contribution waiting, or its post is not shown',
    reject: 'no such contribution waiting',
    remove: 'no such contribution',
    spoiler: 'no such contribution',
  }[asked.command];
  return [
    ...(changed.length > 0 ? [`${done}: ${listed(changed)}.`] : []),
    ...(left.length > 0 ? [`Not changed (${why}): ${listed(left)}.`] : []),
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const asked = readArguments(process.argv.slice(2));
  if (!asked) {
    console.error(USAGE);
    process.exit(2);
  }
  moderate(asked).then(
    (said) => console.log(`${asked.remote ? 'Published' : 'Local'} database.\n${said}`),
    (error: unknown) => {
      const { stderr, stdout, message } = error as Record<'stderr' | 'stdout' | 'message', string>;
      console.error(stderr || stdout || message);
      process.exit(1);
    },
  );
}
