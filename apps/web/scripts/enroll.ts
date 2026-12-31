/**
 * Sets up the codes the moderation page asks for besides its key: makes their secret, shows it as a
 * QR code for the authenticator app, and hands it to Cloudflare once the app has given a right code.
 * The secret is written in no file, argument or environment, and stays on no screen.
 *
 *   npm run moderation:enroll
 */
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { BASE32, seedOf, stepOf } from '../worker/totp.ts';
import { drawn, DRAWN, qrOf } from './qr.ts';
import { secretNames, wrangler } from './wrangler.ts';

export interface Terminal {
  size: () => { columns: number; rows: number };
  /** Writes a line that stays. */
  say: (text: string) => void;
  /** Fills a screen of its own, which `hide` takes away. */
  show: (text: string) => void;
  hide: () => void;
  /** Rejects when whoever is asked stops it. */
  ask: (question: string) => Promise<string>;
}

export interface Outside {
  random: (bytes: number) => Uint8Array;
  now: () => number;
  /** What `wrangler secret list` writes. */
  secrets: () => Promise<string>;
  /** Sets the secret on the site. */
  put: (secret: string) => Promise<void>;
}

/** What the standard recommends (RFC 4226, 4), and as many signs as leave nothing over. */
const BYTES = 20;
const TRIES = 3;
/** The drawing, the address on two lines, the secret by hand, the question and where it is answered. */
const NEEDED = { columns: 80, rows: DRAWN.rows + 7 };

const INTRODUCTION = `This sets up the codes that the moderation page asks for, besides its key.

What comes next is a QR code, and the QR code is the secret: whoever sees it, or a picture or a
recording of it, can make the same codes for ever. Go on only in a terminal of your own, on your own
computer: not in one that is shared, recorded, or run for you by another program.

Have the phone ready, with the authenticator app open where it scans a QR code.`;

const AGAIN = `The codes are already set up. When this is done those of now are worth nothing, and every open
session ends: delete the old entry from the app once the new one works.
`;

const written = (seed: Uint8Array) => {
  const bits = Array.from(seed, (byte) => byte.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{5}/g) ?? []).map((five) => BASE32[parseInt(five, 2)]).join('');
};

/** What a program said when it failed, without the secret should it be there. */
function why(error: unknown, secret?: string): string {
  const { stderr, stdout, message } = error as Record<'stderr' | 'stdout' | 'message', string>;
  const text = (stderr || stdout || message || String(error)).trim();
  return secret === undefined ? text : text.replaceAll(new RegExp(secret, 'gi'), '(the secret)');
}

/** Whether it has been set up. */
export async function enroll(terminal: Terminal, outside: Outside): Promise<boolean> {
  const { say, ask } = terminal;
  const { columns, rows } = terminal.size();
  if (columns < NEEDED.columns || rows < NEEDED.rows) {
    say(
      `Make this window larger and run it again: the QR code needs ${NEEDED.columns} columns and ` +
        `${NEEDED.rows} rows, and there are ${columns} and ${rows}. Nothing was set.`,
    );
    return false;
  }

  // Before there is a secret: that there is a login, and a site to set it on.
  let names: string[];
  try {
    names = secretNames(await outside.secrets());
  } catch (error) {
    say(
      `${why(error)}\n\nCloudflare could not be asked for the secrets of the site. Nothing was set. ` +
        'Run "npx wrangler login" in apps/web and then this again; the app must have been published ' +
        'at least once.',
    );
    return false;
  }
  say(names.includes('MODERATION_TOTP') ? `${AGAIN}\n${INTRODUCTION}` : INTRODUCTION);
  await ask('\nPress Enter to show it, or Ctrl+C to stop here with nothing set. ');

  const secret = written(outside.random(BYTES));
  const seed = seedOf(secret);
  if (seed === null) {
    throw new Error('The secret that was made is not one');
  }
  const address = `otpauth://totp/Bivio:moderazione?secret=${secret}&issuer=Bivio`;
  const picture = `${drawn(qrOf(address))}\n${address}\nBy hand: ${secret}\n`;

  let right = false;
  try {
    for (let turn = 0; turn < TRIES && !right; turn += 1) {
      terminal.show(picture);
      const sent = await ask(
        turn === 0
          ? 'The code that the app shows now: '
          : 'Not that one. Wait for the next code, and write it: ',
      );
      right = (await stepOf(seed, sent, outside.now())) !== 0;
    }
  } finally {
    terminal.hide();
  }
  if (!right) {
    say(
      'None of the codes was right. Nothing was set: delete the entry from the app, look that the ' +
        'clocks of the phone and of this computer are set by themselves, and run this again.',
    );
    return false;
  }

  for (;;) {
    say('The code is right. Handing the secret to Cloudflare: do not close this window...');
    try {
      await outside.put(secret);
      break;
    } catch (error) {
      say(why(error, secret));
      const again = await ask('\nIt did not work. Try again with the same secret? [y/N] ').catch(
        // Stopped here it is not as if nothing had been done.
        () => 'n',
      );
      if (!/^y(es)?$/i.test(again.trim())) {
        say(
          'It is not certain whether it was set: an answer may have been lost on the way. If the ' +
            'code of the app does not let you in, run this again, which makes a new secret, and ' +
            'delete this entry from the app.',
        );
        return false;
      }
    }
  }
  say(
    'Done: the secret is set, and every session that was open has ended. The moderation page asks ' +
      'for a code of the app from the version of the site that knows of the codes: the first time, ' +
      'publish it now with "npm run deploy".\nThe QR code is no longer on this screen. If this window keeps or records ' +
      'what it shows, clear it ("cls") and close it.' +
      (names.includes('MODERATION_KEY')
        ? ''
        : '\n\nThe key is still missing, and without it there is no page: in apps/web, run ' +
          '"npx wrangler secret put MODERATION_KEY".'),
  );
  return true;
}

export type Input = NodeJS.ReadableStream & { isTTY?: boolean };
export type Output = NodeJS.WritableStream & { isTTY?: boolean; columns: number; rows: number };

/** The terminal these are the two ends of. */
export function thisTerminal(input: Input, output: Output): Terminal & { close: () => void } {
  // Nothing that is written is kept, to be given back with the arrows.
  const lines = createInterface({ input, output, terminal: true, historySize: 0 });
  let shown = false;
  let waiting: ((reason: Error) => void) | null = null;
  // The other screen of the terminal: when it goes, nothing of it is left to scroll back to.
  const hide = () => {
    if (shown) {
      shown = false;
      output.write('\u001b[2J\u001b[H\u001b[?1049l');
    }
  };
  process.on('exit', hide);
  // Ctrl+C is heard while something is asked. While the secret is being handed over it is not: to
  // stop there would leave it unknown whether it was set.
  lines.on('SIGINT', () => waiting?.(new Error('Stopped')));
  lines.on('close', () => waiting?.(new Error('Stopped')));
  return {
    size: () => ({ columns: output.columns, rows: output.rows }),
    say: (text) => output.write(`${text}\n`),
    show: (text) => {
      output.write(`${shown ? '' : '\u001b[?1049h'}\u001b[2J\u001b[H${text}`);
      shown = true;
    },
    hide,
    ask: async (question) => {
      try {
        return await Promise.race([
          lines.question(question),
          new Promise<never>((_, reject) => (waiting = reject)),
        ]);
      } finally {
        waiting = null;
      }
    },
    close: () => {
      lines.close();
      process.off('exit', hide);
    },
  };
}

/** What it is done with: Cloudflare, by its `wrangler`, and the random generator of the system. */
export function outsideWith(call: typeof wrangler): Outside {
  const config = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
  return {
    random: randomBytes,
    now: Date.now,
    secrets: () =>
      call(['secret', 'list', '--config', config, '--format', 'json'], { timeout: 60_000 }),
    put: async (secret) => {
      await call(['secret', 'put', 'MODERATION_TOTP', '--config', config], {
        input: secret,
        timeout: 120_000,
      });
    },
  };
}

/** The whole command; gives what the program ends with. */
export async function main(
  input: Input,
  output: Output,
  errors: NodeJS.WritableStream,
  outside: Outside,
): Promise<number> {
  // Sent to a file, what is written would leave the secret there.
  if (!input.isTTY || !output.isTTY) {
    errors.write(
      'This shows a secret, and must be run by you in a terminal of your own. Nothing was set.\n',
    );
    return 1;
  }
  const terminal = thisTerminal(input, output);
  try {
    return (await enroll(terminal, outside)) ? 0 : 1;
  } catch (error) {
    const { message } = error as Error;
    terminal.say(message === 'Stopped' ? '\nStopped. Nothing was set.' : message);
    return 1;
  } finally {
    terminal.close();
  }
}

const real = (path: string) => realpathSync.native(path);
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  process.exit(await main(process.stdin, process.stdout, process.stderr, outsideWith(wrangler)));
}
