import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { appIcons } from './build/icons.ts';
import { buildManifest, readInterfaceTexts } from './build/manifest.ts';
import { appHead, notFoundPage } from './build/pages.ts';
import { assetFileNames, isStoryPicture, KEPT_OFFLINE } from './build/stories.ts';

const texts = readInterfaceTexts(fileURLToPath(new URL('./src/locales', import.meta.url)));
const manifest = buildManifest(texts);

export default defineConfig({
  // Relative addresses: the build works from any folder of a server.
  base: './',
  build: {
    // Each picture of a book stays a file of its own, never part of the code.
    assetsInlineLimit: (file) => (isStoryPicture(file) ? false : undefined),
    rollupOptions: { output: { assetFileNames } },
  },
  plugins: [
    react(),
    appIcons(),
    appHead(manifest.name ?? ''),
    notFoundPage(texts),
    VitePWA({
      manifest,
      // A new version waits until the reader asks for it: see `src/pwa/updates.ts`.
      registerType: 'prompt',
      injectRegister: false,
      includeManifestIcons: false,
      workbox: {
        // Everything the app can show: it has no server to ask once it is on the device.
        globPatterns: [KEPT_OFFLINE],
        // For the server, not for the app: kept, it would be one more address to answer.
        globIgnores: ['404.html'],
        // Takes charge of the first visit at once, so that it can go offline without a reload.
        clientsClaim: true,
        skipWaiting: false,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        // Every file, those named after their content too, is fetched past the browser's cache when
        // it is first kept: a hosting may have let a "not found" be remembered there.
        // The plugin would leave out what is under `assets/`: here the expression matches nothing.
        dontCacheBustURLsMatching: /(?!)/,
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // Only `build/third-party.ts` reads them, to know what the worker is made of.
        sourcemap: process.env.BIVIO_NOTICES === '1',
      },
    }),
  ],
});
