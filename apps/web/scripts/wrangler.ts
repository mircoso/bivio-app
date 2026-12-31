/** Runs the `wrangler` of the repository, and gives what it wrote. */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

interface Options {
  timeout?: number;
  /**
   * A secret to give it by its standard input: other programs can read the arguments of a process
   * and, at times, its environment. It is then told to write no log, where the bodies of its requests
   * would go when somebody has asked for all there is.
   */
  input?: string;
}

/** Runs a program of Node, given by its file. */
export async function run(
  program: string,
  args: readonly string[],
  { input, timeout }: Options = {},
): Promise<string> {
  const running = promisify(execFile)(process.execPath, [program, ...args], {
    // No shell: nothing of what is passed is read as a command.
    env: {
      ...process.env,
      WRANGLER_SEND_METRICS: 'false',
      CI: 'true',
      ...(input !== undefined && {
        WRANGLER_LOG_SANITIZE: 'true',
        WRANGLER_WRITE_LOGS: 'false',
        WRANGLER_LOG: 'log',
      }),
    },
    maxBuffer: 32 * 1024 * 1024,
    ...(timeout !== undefined && { timeout }),
  });
  if (input !== undefined) {
    // It may end before it reads it: that it failed is told by how it ends.
    running.child.stdin?.on('error', () => undefined);
    running.child.stdin?.end(input);
  }
  const { stdout } = await running;
  return stdout;
}

export function wrangler(args: readonly string[], options: Options = {}): Promise<string> {
  const require = createRequire(import.meta.url);
  const program = join(dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');
  return run(program, args, options);
}

/** The names in what `wrangler secret list --format json` writes. */
export function secretNames(output: string): string[] {
  const listed = JSON.parse(output.slice(output.indexOf('['))) as { name: string }[];
  return listed.map(({ name }) => name);
}
