/**
 * Builds a second time, as a newer version of the app and of one of its test books, into folders
 * of their own that are removed when the tests are over. The first build is the one of the web
 * server, in `dist-e2e`; a copy of it has a worker that does not let a newer one in.
 */
import { execSync } from 'node:child_process';
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD } from './site';

/**
 * Added to the worker in charge: from when a newer version is asked for, it has work in its hands for
 * as long as a page of the app is open. By the standard a worker at work is not replaced, not even by
 * one that skips waiting, so every browser holds the new version back. Browsers made from Chromium up
 * to 160 do the same by mistake (see `src/pwa/updates.ts`), later ones no longer: a test that counted
 * on the mistake would try nothing on them.
 */
const CLINGING = `
self.addEventListener('message', (event) => {
  const open = async () =>
    (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).some(
      ({ url }) => !new URL(url).pathname.includes('/updating'),
    );
  const work = async () => {
    while (await open()) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  if (event.data?.type === 'RELEASE') {
    event.waitUntil(work());
  }
});
`;

export default async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'bivio-next-'));
  // The newer books: the square of the test town has changed.
  const books = await mkdtemp(join(tmpdir(), 'bivio-books-'));
  await cp(fileURLToPath(new URL('./books', import.meta.url)), books, { recursive: true });
  const texts = join(books, 'town-walk', 'locales', 'it.json');
  const italian = await readFile(texts, 'utf8');
  await writeFile(texts, italian.replace('La piazza è tranquilla.', 'La piazza è animata.'));

  execSync(`npx vite build --mode e2e --outDir "${folder}" --emptyOutDir`, {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, VITE_BUILD_ID: 'next', BIVIO_E2E_BOOKS: books },
    stdio: 'pipe',
  });
  process.env.BIVIO_NEXT_BUILD = folder;
  const clinging = await mkdtemp(join(tmpdir(), 'bivio-clinging-'));
  await cp(BUILD, clinging, { recursive: true });
  await appendFile(join(clinging, 'sw.js'), CLINGING);
  process.env.BIVIO_CLINGING_BUILD = clinging;
  return async () => {
    await rm(folder, { recursive: true, force: true });
    await rm(clinging, { recursive: true, force: true });
    await rm(books, { recursive: true, force: true });
  };
}
