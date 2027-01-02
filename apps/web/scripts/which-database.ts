/**
 * What the commands on the database of the app say of which one it was: the local one, for trying, or
 * that of the site. Whoever is in a hurry must not believe done on the site what was done elsewhere.
 */

export interface Command {
  /** Its name among the scripts of npm, such as `ads:off`. */
  script: string;
  /** What it was given after that. */
  args: readonly string[];
  remote: boolean;
  /** It changes nothing. */
  reads?: boolean;
  /** What to know before giving it again for the site. */
  note?: string;
}

/** The first thing that is said, whatever follows. */
export function where({ remote, reads }: Pick<Command, 'remote' | 'reads'>): string {
  if (remote) {
    return 'LIVE SITE (the published database).';
  }
  return `LOCAL TEST DATABASE: ${reads ? 'this is NOT the live site.' : 'the live site has NOT changed.'}`;
}

/** What is given to npm to run a command, leaving out which database it is for. */
function line(script: string, args: readonly string[], ...more: readonly string[]): string {
  const given = args.filter(
    (word, index) =>
      !['--local', '--remote', '--persist-to'].includes(word) && args[index - 1] !== '--persist-to',
  );
  return ['npm run', script, '--', ...given, ...more].join(' ');
}

/** The same command, for the site. */
export const onTheSite = (script: string, args: readonly string[]) =>
  line(script, args, '--remote');

export function answer(command: Command, said: string): string {
  const { script, args, remote, note } = command;
  return [
    where(command),
    said,
    ...(remote ? [] : [`For the live site: ${onTheSite(script, args)}`, ...(note ? [note] : [])]),
  ].join('\n');
}

/** What npm makes of an option that it takes for one of its own, cut short. */
const TAKEN_FOR: Readonly<Record<string, string>> = { off: 'offline' };

/**
 * The options that have not come through: with no `--` before them npm takes them for its own, and
 * only says so in passing.
 */
export const heldByNpm = (
  args: readonly string[],
  options: readonly string[],
  env: NodeJS.ProcessEnv,
) =>
  options.filter(
    (option) =>
      !args.includes(`--${option}`) &&
      !['', 'false', undefined].includes(env[`npm_config_${TAKEN_FOR[option] ?? option}`]),
  );

/** Ends the program, with nothing done, when npm has kept one of these options of the command. */
export function stopIfHeld(script: string, args: readonly string[], options: readonly string[]) {
  const held = heldByNpm(args, options, process.env);
  if (held.length === 0) {
    return;
  }
  const others = held.filter((option) => option !== 'remote').map((option) => `--${option}`);
  const right =
    held.includes('remote') || args.includes('--remote')
      ? onTheSite(script, [...args, ...others])
      : line(script, args, ...others);
  console.error(
    `NOTHING HAS BEEN DONE: npm has kept ${held.map((option) => `--${option}`).join(' and ')} ` +
      `for itself, and the live site has NOT changed.\nTwo dashes go before it: ${right}`,
  );
  process.exit(2);
}

/** Says how it went, and ends the program with an error when it has failed. */
export async function tell(
  command: Command,
  work: Promise<string>,
  explain = (failure: string) => failure,
): Promise<void> {
  try {
    console.log(answer(command, await work));
  } catch (error) {
    const { stderr, stdout, message } = error as Record<'stderr' | 'stdout' | 'message', string>;
    const failure = [stdout, stderr || message].filter(Boolean).join('\n');
    console.error(`${where(command)} The command has failed.\n${explain(failure)}`);
    process.exit(1);
  }
}
