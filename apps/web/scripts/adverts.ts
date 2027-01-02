/**
 * The switch of the adverts of Google, from the command line, with the author's own Cloudflare login.
 * The app asks for it before it shows an advert, and again while it shows one: it follows in about a
 * minute, with nothing to publish.
 *
 *   node apps/web/scripts/adverts.ts <status|off|on> [--remote]
 *
 * It works on the local test database unless `--remote` is given, and says each time which one it was:
 * whoever is in a hurry to switch the site off must not believe it done when it is not.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADVERTS_SQL, turnSql, type AdvertsRow } from '../worker/adverts.ts';
import { d1 } from './moderate.ts';
import { answer, stopIfHeld, tell, type Command } from './which-database.ts';

const USAGE = `Usage: node apps/web/scripts/adverts.ts <command> [--remote]

  status   say whether the adverts of Google are on
  off      switch them off, for everybody, in about a minute
  on       switch them on again

It works on the local test database; --remote works on the live site (wrangler login first). With npm,
two dashes go before it: npm run ads:off -- --remote

An app built without the number of a unit has no adverts, whatever is said here.`;

const COMMANDS = ['status', 'off', 'on'] as const;

export interface Asked {
  command: (typeof COMMANDS)[number];
  remote: boolean;
  /** Where the local database is, when not where `wrangler dev` keeps it. */
  state?: string;
}

/** Null when it cannot be understood: nothing is then done. */
export function readArguments(args: readonly string[]): Asked | null {
  const [word, ...rest] = args;
  const command = COMMANDS.find((one) => one === word);
  let remote = false;
  let local = false;
  let state: string | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index] === '--remote') {
      remote = true;
    } else if (rest[index] === '--local') {
      local = true;
    } else if (rest[index] === '--persist-to' && rest[index + 1] !== undefined) {
      state = rest[(index += 1)];
    } else {
      return null;
    }
  }
  if (!command || (remote && (local || state !== undefined))) {
    return null;
  }
  return { command, remote, ...(state !== undefined && { state }) };
}

const asCommand = ({ command, remote }: Asked): Command => ({
  script: `ads:${command}`,
  args: [],
  remote,
  reads: command === 'status',
});

/** How the switch is, in the words of who asked. Without a row nothing says that they are on. */
function described({ remote }: Asked, row: AdvertsRow | undefined): string {
  const adverts = row
    ? `adverts are ${row.state}, since ${row.changed_at.slice(0, 16).replace('T', ' ')} UTC.`
    : 'adverts are off: nothing says otherwise.';
  return `${remote ? 'The' : 'In the test database the'} ${adverts}`;
}

/** What is said once it is done. */
export const report = (asked: Asked, row: AdvertsRow | undefined) =>
  answer(asCommand(asked), described(asked, row));

async function turn(asked: Asked): Promise<string> {
  const sql = asked.command === 'status' ? ADVERTS_SQL : turnSql(asked.command);
  const output = await d1(['execute'], asked, ['--command', sql, '--json', '--yes']);
  const [result] = JSON.parse(output.slice(output.indexOf('['))) as { results: AdvertsRow[] }[];
  return described(asked, result?.results[0]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const asked = readArguments(args);
  if (!asked) {
    console.error(USAGE);
    process.exit(2);
  }
  stopIfHeld(`ads:${asked.command}`, args.slice(1), ['remote']);
  void tell(asCommand(asked), turn(asked), (failure) =>
    /no such table/.test(failure)
      ? 'The database has no switch yet, so there are no adverts. Apply the migrations with ' +
        `"npx wrangler d1 migrations apply bivio ${asked.remote ? '--remote' : '--local'}", ` +
        'in apps/web.'
      : failure,
  );
}
