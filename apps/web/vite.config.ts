import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { appIcons } from './build/icons.ts';
import { bookFolders, KEPT_OFFLINE, libraryPlugin } from './build/library.ts';
import { buildManifest, readInterfaceTexts } from './build/manifest.ts';
import { AD_POLICY, adPolicyPlugin, adsOffPlugin, checkedUnit } from './build/ads.ts';
import { readPrivacyTexts } from './build/privacy.ts';
import { seoPlugin } from './build/seo.ts';
import { hostingOf } from './scripts/hosting.ts';
import { appHead, notFoundPage, updatingPage } from './build/pages.ts';
import { APART } from './src/books/shared.ts';
import { opinionsEnabled } from './src/opinions/client.ts';
import { ADS } from './src/support/ads.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const texts = readInterfaceTexts(here('./src/locales'));
const manifest = buildManifest(texts);

export default defineConfig(({ mode }) => {
  // The build the end-to-end tests run against has books of its own besides.
  // The tests of new versions give their second build other ones.
  const ofTests = process.env.BIVIO_E2E_BOOKS ?? here('./e2e/books');
  // The tests of the library count its books: for them a build has those of the tests alone.
  const invented = mode === 'e2e' && process.env.BIVIO_E2E_INVENTED_ONLY === '1';
  const books = [
    ...(invented ? [] : bookFolders(mode, here('../..'))),
    ...(mode === 'e2e' ? [ofTests] : []),
  ];
  // The books that wait, which only the build of the official site has: `scripts/build-site.ts`.
  const apart = process.env.BIVIO_AWAITING;
  // Development and test builds carry the adverts, to switch them on by the address.
  const forTrying = mode === 'development' || mode === 'e2e';
  const withAds = ADS.provider !== 'none' || forTrying;
  // `build/house-state.ts` sets the variable: a published build never reads it.
  const askedFor = ['house', 'adsense'].find((provider) => provider === process.env.BIVIO_ADS);
  const adsOfRun = (forTrying && askedFor) || null;
  if (ADS.provider === 'adsense') {
    checkedUnit(ADS.adsense.slot);
  }
  // The tests of new versions give a build another policy: a published one never reads the variable.
  const policy = (forTrying && process.env.BIVIO_AD_POLICY) || AD_POLICY;
  const withGoogle = ADS.provider === 'adsense' || adsOfRun === 'adsense';
  return {
    define: {
      __WITH_ADS__: JSON.stringify(withAds),
      __ADS_OF_RUN__: JSON.stringify(adsOfRun),
    },
    // Relative addresses: the build works from any folder of a server.
    base: './',
    build: {
      rolldownOptions: {
        // The moderation page is apart: nothing of it is part of the app.
        input: { index: here('./index.html'), moderation: here('./moderation.html') },
      },
    },
    plugins: [
      react(),
      ...(withAds ? [] : [adsOffPlugin()]),
      ...(withGoogle ? [adPolicyPlugin(here('./public/_headers'), policy)] : []),
      libraryPlugin(books, { apart }),
      appIcons(),
      appHead(manifest.name ?? ''),
      notFoundPage(texts),
      updatingPage(),
      // Only the published books: never the drafts, nor those of the tests.
      seoPlugin(invented ? [] : [here('../../stories')], hostingOf(here('.')).vars?.OFFICIAL_HOST, {
        texts: readPrivacyTexts(here('./src/locales'), here('./src/support')),
        withGoogle,
        withOpinions: opinionsEnabled(mode, process.env.VITE_OPINIONS),
      }),
      VitePWA({
        manifest,
        // A new version waits until the reader asks for it: see `src/pwa/updates.ts`.
        registerType: 'prompt',
        injectRegister: false,
        includeManifestIcons: false,
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        injectManifest: {
          // Everything the app can show but the books, which are kept as they are opened.
          globPatterns: [KEPT_OFFLINE],
          // The 404 page is for the server: kept, it would be one more address to answer. The
          // moderation page is for the author alone, and is always asked of the server.
          // What is under the last is not for everyone: not even its names are to be listed here.
          globIgnores: [
            '404.html',
            'assets/img/**',
            'moderation.html',
            'assets/moderation-*',
            `${APART}**`,
          ],
          // Every file, those named after their content too, is fetched past the browser's cache
          // when it is first kept: a hosting may have let a "not found" be remembered there.
          // The plugin would leave out what is under `assets/`: here the expression matches nothing.
          dontCacheBustURLsMatching: /(?!)/,
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          rollupFormat: 'iife',
          // Only `build/third-party.ts` reads them, to know what the worker is made of.
          sourcemap: process.env.BIVIO_NOTICES === '1',
          buildPlugins: { vite: [libraryPlugin(books, { publish: false })] },
        },
      }),
    ],
  };
});
