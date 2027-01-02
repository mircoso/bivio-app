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
import { AD_POLICY } from '../build/ads';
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

/** The test books, and as many copies of one of them as asked, each with a title of its own. */
async function addCopies(folder: string, count: number) {
  const books = fileURLToPath(new URL('./books', import.meta.url));
  await cp(books, folder, { recursive: true });
  const original = join(books, 'short-night');
  for (let number = 1; number <= count; number += 1) {
    const label = String(number).padStart(2, '0');
    const copy = join(folder, `shelf-${label}`);
    await cp(original, copy, { recursive: true });
    const edit = async (file: string, change: object) => {
      const at = join(copy, file);
      const read = JSON.parse(await readFile(at, 'utf8')) as object;
      await writeFile(at, JSON.stringify({ ...read, ...change }));
    };
    // Numbered from the last to the first: the recommended order is not that of the titles.
    await edit('story.json', { id: `shelf-${label}`, order: count - number + 1 });
    await edit('locales/it.json', { title: `Scaffale ${label}` });
    await edit('locales/en.json', { title: `Shelf ${label}` });
  }
}

export default async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'bivio-next-'));
  // The newer books: the square of the test town has changed.
  const books = await mkdtemp(join(tmpdir(), 'bivio-books-'));
  await cp(fileURLToPath(new URL('./books', import.meta.url)), books, { recursive: true });
  const texts = join(books, 'town-walk', 'locales', 'it.json');
  const italian = await readFile(texts, 'utf8');
  await writeFile(texts, italian.replace('La piazza è tranquilla.', 'La piazza è animata.'));

  /** With `alone`, the build has the books of the folder and none of the repository. */
  const build = (out: string, of: string, id: string, alone = false) =>
    execSync(`npx vite build --mode e2e --outDir "${out}" --emptyOutDir`, {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        VITE_BUILD_ID: id,
        BIVIO_E2E_BOOKS: of,
        BIVIO_E2E_INVENTED_ONLY: alone ? '1' : '0',
      },
      stdio: 'pipe',
    });
  build(folder, books, 'next');
  process.env.BIVIO_NEXT_BUILD = folder;
  // Libraries whose number of books is known, however many real ones there are: the four test
  // books, and with them enough copies of one of theirs for three pages.
  const few = await mkdtemp(join(tmpdir(), 'bivio-few-'));
  build(few, fileURLToPath(new URL('./books', import.meta.url)), 'few', true);
  process.env.BIVIO_FEW_BUILD = few;
  const shelf = await mkdtemp(join(tmpdir(), 'bivio-shelf-'));
  await addCopies(shelf, 22);
  const crowded = await mkdtemp(join(tmpdir(), 'bivio-crowded-'));
  build(crowded, shelf, 'crowded', true);
  process.env.BIVIO_CROWDED_BUILD = crowded;
  // The policy of a build with the adverts of Google is a header: only behind the worker is it given.
  const google = await mkdtemp(join(tmpdir(), 'bivio-google-'));
  const corrected = await mkdtemp(join(tmpdir(), 'bivio-corrected-'));
  if (process.env.BIVIO_E2E_WORKER === '1') {
    const asked = process.env.BIVIO_ADS;
    process.env.BIVIO_ADS = 'adsense';
    const same = fileURLToPath(new URL('./books', import.meta.url));
    build(google, same, 'google');
    // The same again, but for the policy.
    process.env.BIVIO_AD_POLICY = `${AD_POLICY}; media-src https:`;
    build(corrected, same, 'google');
    delete process.env.BIVIO_AD_POLICY;
    if (asked === undefined) {
      delete process.env.BIVIO_ADS;
    } else {
      process.env.BIVIO_ADS = asked;
    }
    process.env.BIVIO_GOOGLE_BUILD = google;
    process.env.BIVIO_CORRECTED_BUILD = corrected;
  }
  const clinging = await mkdtemp(join(tmpdir(), 'bivio-clinging-'));
  await cp(BUILD, clinging, { recursive: true });
  await appendFile(join(clinging, 'sw.js'), CLINGING);
  process.env.BIVIO_CLINGING_BUILD = clinging;
  return async () => {
    await rm(folder, { recursive: true, force: true });
    await rm(clinging, { recursive: true, force: true });
    await rm(books, { recursive: true, force: true });
    await rm(few, { recursive: true, force: true });
    await rm(crowded, { recursive: true, force: true });
    await rm(google, { recursive: true, force: true });
    await rm(corrected, { recursive: true, force: true });
    await rm(shelf, { recursive: true, force: true });
  };
}
