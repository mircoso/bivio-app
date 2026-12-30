/**
 * Builds a second time, as a newer version of the app, into a folder of its own that is removed
 * when the tests are over. The first build is the one of the web server, in `dist-e2e`.
 */
import { execSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'bivio-next-'));
  execSync(`npx vite build --mode e2e --outDir "${folder}" --emptyOutDir`, {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, VITE_BUILD_ID: 'next' },
    stdio: 'pipe',
  });
  process.env.BIVIO_NEXT_BUILD = folder;
  return () => rm(folder, { recursive: true, force: true });
}
