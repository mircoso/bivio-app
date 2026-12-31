/** Runs the `wrangler` of the repository, and gives what it wrote. */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

export async function wrangler(
  args: readonly string[],
  options: { timeout?: number } = {},
): Promise<string> {
  const require = createRequire(import.meta.url);
  const program = join(dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');
  const { stdout } = await promisify(execFile)(process.execPath, [program, ...args], {
    // No shell: nothing of what is passed is read as a command.
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: 'true' },
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  });
  return stdout;
}
