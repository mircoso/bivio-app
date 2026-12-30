/**
 * Builds a second time, as a newer version of the app and of one of its test books, into folders
 * of their own that are removed when the tests are over. The first build is the one of the web
 * server, in `dist-e2e`.
 */
import { execSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  return async () => {
    await rm(folder, { recursive: true, force: true });
    await rm(books, { recursive: true, force: true });
  };
}
