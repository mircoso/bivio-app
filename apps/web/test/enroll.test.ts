// @vitest-environment node
/** The command that sets up the codes: what it shows, what it hands over, and when it does not. */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { enroll, main, outsideWith, thisTerminal, type Terminal } from '../scripts/enroll';
import { drawn, qrOf } from '../scripts/qr';
import { run } from '../scripts/wrangler';
import { codeAt, seedOf, STEP_MS } from '../worker/totp';

/** What the made-up random generator of these tests gives, and how it is written. */
const SEED = new TextEncoder().encode('12345678901234567890');
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const ADDRESS = `otpauth://totp/Bivio:moderazione?secret=${SECRET}&issuer=Bivio`;
const TIME = Date.parse('2026-12-31T10:00:00Z');

let said: string[];
let shown: string[];
let open: boolean;
let asked: string[];
let answers: string[];
let handed: string[];
let secrets: () => Promise<string>;
let put: (secret: string) => Promise<void>;
let size: { columns: number; rows: number };

/** As it is sent by the keyboard. */
const typed = (text: string) => `${text}\r`;
const listOf = (...names: string[]) => JSON.stringify(names.map((name) => ({ name })));
const code = (away = 0) => codeAt(seedOf(SECRET) as typeof SEED, TIME / STEP_MS + away);

beforeEach(() => {
  [said, shown, asked, answers, handed] = [[], [], [], [], []];
  open = false;
  size = { columns: 120, rows: 30 };
  secrets = async () => listOf('MODERATION_KEY');
  put = async (secret) => {
    handed.push(secret);
  };
});

/** Runs it; each question is answered in turn, and to ask one more is to be stopped by Ctrl+C. */
function start(): Promise<boolean> {
  const terminal: Terminal = {
    size: () => size,
    say: (text) => said.push(text),
    show: (text) => {
      open = true;
      shown.push(text);
    },
    hide: () => (open = false),
    ask: async (question) => {
      asked.push(question);
      const answer = answers.shift();
      if (answer === undefined) {
        throw new Error('Ctrl+C');
      }
      return answer;
    },
  };
  return enroll(terminal, {
    random: () => SEED,
    now: () => TIME,
    secrets: () => secrets(),
    put: (secret) => put(secret),
  });
}
const everythingSaid = () => [...said, ...asked].join('\n');

describe('setting up the codes', () => {
  it('shows the QR code, takes a code of the app, and only then hands the secret over', async () => {
    put = async (secret) => {
      // The code is no longer on the screen while it is handed over.
      expect(open).toBe(false);
      handed.push(secret);
    };
    answers = ['', await code()];

    expect(await start()).toBe(true);

    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain(drawn(qrOf(ADDRESS)));
    expect(shown[0]).toContain(ADDRESS);
    expect(handed).toEqual([SECRET]);
    expect(said.at(-1)).toContain('Done');
    // The first time what is published does not ask for it yet.
    expect(said.at(-1)).toMatch(/npm run deploy/);
  });

  it('writes the secret nowhere but on the screen that is taken away', async () => {
    answers = ['', '000000', await code()];
    await start();

    expect(everythingSaid()).not.toContain(SECRET);
    expect(everythingSaid()).not.toContain(SECRET.slice(0, 8));
    expect(open).toBe(false);
    expect(JSON.stringify(process.env)).not.toContain(SECRET);
    expect(process.argv.join()).not.toContain(SECRET);
  });

  it('says what the QR code is before it shows it, and waits', async () => {
    await expect(start()).rejects.toThrow('Ctrl+C');

    expect(shown).toEqual([]);
    expect(said.join('\n')).toMatch(/whoever sees it/i);
    expect(said.join('\n')).toMatch(/terminal of your own/);
    expect(said.join('\n')).toMatch(/shared|recorded/);
    expect(handed).toEqual([]);
  });

  it('says that the old codes and the open sessions end, when there are some', async () => {
    answers = ['', await code()];
    await start();
    expect(everythingSaid()).not.toMatch(/already set up/);

    secrets = async () => listOf('MODERATION_KEY', 'MODERATION_TOTP');
    [said, answers] = [[], ['', await code()]];
    await start();
    expect(said[0]).toMatch(/already set up/);
    expect(said[0]).toMatch(/session/);
  });

  it('says that the key is missing too', async () => {
    secrets = async () => listOf();
    answers = ['', await code()];
    await start();

    expect(said.join('\n')).toContain('npx wrangler secret put MODERATION_KEY');
  });

  it('takes the code of a clock one step away, as the site does', async () => {
    answers = ['', await code(-1)];

    expect(await start()).toBe(true);
  });
});

describe('nothing is set', () => {
  it('with a wrong code: another is asked for, twice, and that is all', async () => {
    answers = ['', '000000', '', await code(2), await code()];

    expect(await start()).toBe(false);

    expect(handed).toEqual([]);
    expect(open).toBe(false);
    expect(answers).toHaveLength(1);
    expect(said.at(-1)).toMatch(/Nothing was set/);
    expect(said.at(-1)).toMatch(/clock/);
    // The one on the phone is of no use, and would only be mistaken for the next.
    expect(said.at(-1)).toMatch(/delete/i);
  });

  it('when it is stopped at the code, and the QR code goes', async () => {
    answers = [''];

    await expect(start()).rejects.toThrow('Ctrl+C');

    expect(open).toBe(false);
    expect(handed).toEqual([]);
  });

  it('when Cloudflare cannot be asked: no secret is even made', async () => {
    secrets = () => Promise.reject(Object.assign(new Error('x'), { stderr: 'Not logged in.' }));
    answers = ['', await code()];

    expect(await start()).toBe(false);

    expect(asked).toEqual([]);
    expect(shown).toEqual([]);
    expect(said.at(-1)).toContain('Not logged in.');
    expect(said.at(-1)).toContain('npx wrangler login');
    expect(said.at(-1)).toMatch(/Nothing was set/);
  });

  it('when what it answers is not a list', async () => {
    secrets = async () => 'Something else';

    expect(await start()).toBe(false);
    expect(shown).toEqual([]);
  });

  it.each([
    [79, 30],
    [120, 29],
  ])('in a window where the QR code would be cut: %s by %s', async (columns, rows) => {
    size = { columns, rows };

    expect(await start()).toBe(false);

    expect(shown).toEqual([]);
    expect(said.at(-1)).toMatch(/larger/);
  });
});

describe('when it cannot be handed over', () => {
  const failing = (stderr: string) => async (secret: string) => {
    handed.push(secret);
    throw Object.assign(new Error(`Command failed ${secret}`), { stderr });
  };

  it('it can be tried again with the same secret, which the phone has already', async () => {
    const works = put;
    const fails = failing('A request to the Cloudflare API failed.');
    put = async (secret) => {
      put = works;
      return fails(secret);
    };
    answers = ['', await code(), 'y'];

    expect(await start()).toBe(true);

    expect(handed).toEqual([SECRET, SECRET]);
    expect(said.join('\n')).toContain('A request to the Cloudflare API failed.');
  });

  it('it says that it may have been set or not, and what to do', async () => {
    put = failing('Timed out');
    answers = ['', await code(), 'n'];

    expect(await start()).toBe(false);

    expect(said.at(-1)).toMatch(/not certain/);
    expect(said.at(-1)).toMatch(/run this again/i);
  });

  it('it says the same when it is stopped at that question: something may have been set', async () => {
    put = failing('Timed out');
    answers = ['', await code()];

    expect(await start()).toBe(false);

    expect(said.at(-1)).toMatch(/not certain/);
  });

  it('what it tells of the failure never has the secret in it', async () => {
    put = failing(`body: {"text":"${SECRET}"} ${SECRET.toLowerCase()}`);
    answers = ['', await code(), 'n'];

    await start();

    expect(everythingSaid().toUpperCase()).not.toContain(SECRET);
    expect(everythingSaid()).toContain('body:');
  });
});

const folder = mkdtempSync(join(tmpdir(), 'bivio-enroll-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('the program it is handed to', () => {
  // Stands in for wrangler: it writes down all it is given.
  const program = join(folder, 'stand-in.mjs');
  const written = join(folder, 'given.json');
  writeFileSync(
    program,
    `import { readFileSync, writeFileSync } from 'node:fs';
     const input = readFileSync(0, 'utf8');
     const { argv, execArgv, env, stdin } = process;
     writeFileSync(${JSON.stringify(written)}, JSON.stringify({ input, argv, execArgv, env, tty: !!stdin.isTTY }));
     if (argv.includes('fail')) { console.error('No: ' + argv.length); process.exit(1); }
     console.log('ok');`,
  );
  const given = () =>
    JSON.parse(readFileSync(written, 'utf8')) as {
      input: string;
      argv: string[];
      execArgv: string[];
      env: Record<string, string>;
      tty: boolean;
    };

  it('has the secret by its standard input, and nowhere else', async () => {
    expect(await run(program, ['secret', 'put', 'X'], { input: SECRET })).toBe('ok\n');

    const { input, argv, execArgv, env, tty } = given();
    expect(input).toBe(SECRET);
    expect(tty).toBe(false);
    expect(argv.slice(2)).toEqual(['secret', 'put', 'X']);
    expect(JSON.stringify([argv, execArgv, env])).not.toContain(SECRET);
    expect(JSON.stringify(process.env)).not.toContain(SECRET);
  });

  it('is told to keep no log of it, whatever the environment says', async () => {
    const before = { ...process.env };
    process.env.WRANGLER_LOG_SANITIZE = 'false';
    process.env.WRANGLER_WRITE_LOGS = 'true';
    process.env.WRANGLER_LOG = 'debug';
    try {
      await run(program, [], { input: SECRET });
    } finally {
      process.env = before;
    }

    expect(given().env).toMatchObject({
      WRANGLER_LOG_SANITIZE: 'true',
      WRANGLER_WRITE_LOGS: 'false',
      WRANGLER_LOG: 'log',
    });
  });

  it('is said to have failed when it does, with what it said', async () => {
    await expect(run(program, ['fail'], { input: SECRET })).rejects.toMatchObject({
      stderr: expect.stringContaining('No: 3') as string,
    });
  });
});

describe('the terminal it runs in, and what it runs', () => {
  const ENTER = '\u001b[?1049h';
  const CLEAR = '\u001b[2J\u001b[H';
  const LEAVE = `${CLEAR}\u001b[?1049l`;
  const CTRL_C = '\u0003';
  const CONFIG = fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));

  /** The two ends of a terminal, and all that is written on it. */
  function streams({ inputTTY = true, outputTTY = true } = {}) {
    const input = Object.assign(new PassThrough(), { isTTY: inputTTY });
    const output = Object.assign(new PassThrough(), { isTTY: outputTTY, columns: 120, rows: 30 });
    const errors = new PassThrough();
    const written = { output: '', errors: '' };
    output.on('data', (text) => (written.output += String(text)));
    errors.on('data', (text) => (written.errors += String(text)));
    /** Types when it has been asked for, as a person would. */
    const answer = async (question: string, typed: string | (() => Promise<string>)) => {
      await expect.poll(() => written.output.split(question).length - 1).toBeGreaterThan(0);
      input.write(typeof typed === 'string' ? typed : await typed());
    };
    return { input, output, errors, written, answer };
  }
  type Streams = ReturnType<typeof streams>;

  const shownSecret = ({ written }: Streams) =>
    /By hand: ([A-Z2-7]+)/.exec(written.output)?.[1] as string;
  const codeOf = async (secret: string) =>
    codeAt(seedOf(secret) as typeof SEED, Math.floor(Date.now() / STEP_MS));

  /** Every call to `wrangler`, and what was on the terminal when the secret was handed over. */
  function standIn(terminal: Streams, during: () => Promise<void> = async () => undefined) {
    const calls: { args: readonly string[]; input: string | undefined; before: string }[] = [];
    const outside = outsideWith(async (args, { input } = {}) => {
      calls.push({ args, input, before: terminal.written.output });
      if (args[1] === 'put') {
        await during();
      }
      return listOf('MODERATION_KEY');
    });
    return { calls, outside };
  }

  /** Goes through it as the author would, up to the code, which is given by `last`. */
  async function through(
    terminal: Streams,
    outside: ReturnType<typeof outsideWith>,
    last: () => Promise<string>,
  ): Promise<number> {
    const { input, output, errors, answer } = terminal;
    const ended = main(input, output, errors, outside);
    await answer('Press Enter', '\r');
    await answer('shows now: ', last);
    return ended;
  }

  /** The secret is written on the other screen alone, which is cleared as it is left. */
  function expectGone({ written }: Streams, secret: string) {
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const [entered, left] = [written.output.indexOf(ENTER), written.output.lastIndexOf(LEAVE)];
    expect(entered).toBeGreaterThan(-1);
    expect(written.output.indexOf(secret)).toBeGreaterThan(entered);
    expect(left).toBeGreaterThan(written.output.lastIndexOf(secret));
    expect(written.output.split(ENTER)).toHaveLength(2);
    expect(written.output.split('\u001b[?1049l')).toHaveLength(2);
    expect(written.errors).not.toContain(secret);
  }

  it('shows the secret on the other screen, leaves it, and only then hands it over', async () => {
    const terminal = streams();
    const { calls, outside } = standIn(terminal);

    expect(await through(terminal, outside, () => codeOf(shownSecret(terminal)).then(typed))).toBe(
      0,
    );

    const secret = shownSecret(terminal);
    expectGone(terminal, secret);
    expect(calls.map(({ args }) => args)).toEqual([
      ['secret', 'list', '--config', CONFIG, '--format', 'json'],
      ['secret', 'put', 'MODERATION_TOTP', '--config', CONFIG],
    ]);
    expect(calls.map(({ input }) => input)).toEqual([undefined, secret]);
    expect(calls[0]?.before).toBe('');
    expect(calls[1]?.before).toContain(LEAVE);
    expect(terminal.written.output).toContain('Done');
  });

  it('makes another secret each time, of twenty bytes', async () => {
    const secrets: string[] = [];
    for (let turn = 0; turn < 2; turn += 1) {
      const terminal = streams();
      await through(terminal, standIn(terminal).outside, async () => CTRL_C);
      secrets.push(shownSecret(terminal));
    }

    for (const secret of secrets) {
      expect(seedOf(secret)).toHaveLength(20);
      expect(new Set(seedOf(secret)).size).toBeGreaterThan(5);
    }
    expect(secrets[0]).not.toBe(secrets[1]);
  });

  it('does not hear Ctrl+C while the secret is handed over: it goes on to the end', async () => {
    const terminal = streams();
    const { calls, outside } = standIn(terminal, async () => {
      terminal.input.write(CTRL_C);
      terminal.input.write(CTRL_C);
      // What was typed has been read when what is typed after it is written back.
      terminal.input.write('read');
      await expect.poll(() => terminal.written.output.endsWith('read')).toBe(true);
    });

    expect(await through(terminal, outside, () => codeOf(shownSecret(terminal)).then(typed))).toBe(
      0,
    );

    expect(calls).toHaveLength(2);
    expect(terminal.written.output).toContain('Done');
    expect(terminal.written.output).not.toContain('Stopped');
  });

  it('leaves the other screen when it is stopped by Ctrl+C at the code', async () => {
    const terminal = streams();
    const { calls, outside } = standIn(terminal);

    expect(await through(terminal, outside, async () => CTRL_C)).toBe(1);

    expectGone(terminal, shownSecret(terminal));
    expect(calls).toHaveLength(1);
    expect(terminal.written.output).toContain('Nothing was set');
  });

  it('leaves it after three wrong codes, and when something breaks', async () => {
    const wrong = streams();
    const ended = through(wrong, standIn(wrong).outside, async () => '1\r');
    await wrong.answer('Not that one', '2\r');
    await expect.poll(() => wrong.written.output.split('Not that one')).toHaveLength(3);
    wrong.input.write('3\r');
    expect(await ended).toBe(1);
    expectGone(wrong, shownSecret(wrong));

    const broken = streams();
    const { outside } = standIn(broken);
    outside.now = () => {
      throw new Error('No clock');
    };
    expect(await through(broken, outside, async () => '1\r')).toBe(1);
    expectGone(broken, shownSecret(broken));
    expect(broken.written.output).toContain('No clock');
  });

  it('leaves it when the program is ended from elsewhere', () => {
    const script = join(folder, 'ended.mjs');
    const screen = join(folder, 'screen.txt');
    writeFileSync(
      script,
      `import { thisTerminal } from ${JSON.stringify(new URL('../scripts/enroll.ts', import.meta.url).href)};
       thisTerminal(process.stdin, process.stdout).show('the picture');
       process.exit(3);`,
    );
    const file = openSync(screen, 'w');
    const { status } = spawnSync(process.execPath, [script], { stdio: ['pipe', file, 'pipe'] });
    closeSync(file);

    expect(status).toBe(3);
    expect(readFileSync(screen, 'utf8')).toBe(`${ENTER}${CLEAR}the picture${LEAVE}`);
  });

  it('does not keep what is typed, to be given back with the arrows', async () => {
    const { input, output, answer } = streams();
    const terminal = thisTerminal(input, output);
    const first = terminal.ask('First? ');
    await answer('First? ', '123456\r');
    expect(await first).toBe('123456');

    const second = terminal.ask('Second? ');
    await answer('Second? ', '\u001b[A\r');
    expect(await second).toBe('');
    terminal.close();
  });

  it.each([
    ['what is typed does not come from one', { inputTTY: false }],
    ['what is written does not go to one', { outputTTY: false }],
    ['neither does', { inputTTY: false, outputTTY: false }],
  ])('is refused when %s', async (_case, which) => {
    const terminal = streams(which);
    const { calls, outside } = standIn(terminal);

    expect(await main(terminal.input, terminal.output, terminal.errors, outside)).toBe(1);

    expect(calls).toEqual([]);
    expect(terminal.written.output).toBe('');
    expect(terminal.written.errors).toContain('terminal of your own');
  });
});

describe('the command itself', () => {
  it('does nothing where there is no terminal to look at: a script, a log, a tool', () => {
    const script = fileURLToPath(new URL('../scripts/enroll.ts', import.meta.url));

    const { status, stdout, stderr } = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      input: '\n000000\n',
      // It would not find anything to run either.
      env: { ...process.env, CLOUDFLARE_API_BASE_URL: 'http://127.0.0.1:9' },
    });

    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('terminal');
    expect(stderr).not.toContain('otpauth');
  });

  it('is there under the name the guide gives', () => {
    const { scripts } = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as { scripts: Record<string, string> };

    expect(scripts['moderation:enroll']).toBe('node apps/web/scripts/enroll.ts');
  });
});
