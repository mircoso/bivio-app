/**
 * Builds the app for the official site: with the books of `drafts` apart, where the server gives them
 * to their administrator alone until they are published (`worker/books.ts`). A plain `npm run build`
 * has nothing of them, and can be put on any hosting.
 *
 * Each draft goes through the checks of a published book, which for a long one takes half a minute.
 */
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

process.env.BIVIO_AWAITING = fileURLToPath(new URL('../../../drafts', import.meta.url));
await build({ root: fileURLToPath(new URL('..', import.meta.url)) });
