/**
 * `wrangler dev` over the build for tests, with a local database of its own made anew: what
 * Cloudflare runs, on this machine. The configuration is the published one but for the folder of
 * the files.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostingOf } from '../scripts/hosting.ts';
import { d1 } from '../scripts/moderate.ts';

const port = process.argv[2] as string;
const state = process.env.BIVIO_E2E_STATE as string;
const app = fileURLToPath(new URL('..', import.meta.url));

rmSync(state, { recursive: true, force: true });
mkdirSync(state, { recursive: true });
const config = join(state, 'wrangler.json');
writeFileSync(config, JSON.stringify(hostingOf(app, 'dist-e2e')));
await d1(['migrations', 'apply'], { remote: false, state });

const require = createRequire(import.meta.url);
const wrangler = join(dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');
spawn(
  process.execPath,
  [
    wrangler,
    'dev',
    '--config',
    config,
    '--port',
    port,
    '--persist-to',
    state,
    // Writing is open here, whatever the published configuration says.
    '--var',
    'SUBMISSIONS_PAUSED:no',
    // Everything comes from this one machine: the limits have tests of their own.
    '--var',
    'SUBMISSIONS_PER_SOURCE:100',
    '--var',
    'READS_PER_SOURCE:100000',
    // What a test approves must be in the averages at once.
    '--var',
    'RATINGS_CACHE_SECONDS:0',
  ],
  { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
).on('exit', (code) => process.exit(code ?? 1));
