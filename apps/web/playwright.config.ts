/**
 * End-to-end tests run against a production build made for testing (it honours `?seed=`), served
 * from a folder below the root of the server, as the app must work there too.
 *
 * With `playwright.worker.config.ts` the same tests, and those of the opinions, run against the
 * build as it is published: behind the worker, with a local database.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

export function configFor(worker: boolean) {
  // Another copy of the repository may be running its own tests on this machine.
  const port = Number(process.env.BIVIO_E2E_PORT ?? (worker ? 4179 : 4178));
  // Behind the worker the app is at the root, where its routes are.
  const address = `http://localhost:${port}/${worker ? '' : 'bivio/'}`;
  const build = 'npx vite build --mode e2e --outDir dist-e2e';
  if (worker) {
    // Read by the builds, by the servers and by the tests, in every process of the run.
    process.env.BIVIO_E2E_WORKER = '1';
    process.env.VITE_OPINIONS = 'on';
    process.env.BIVIO_AWAITING = fileURLToPath(new URL('./e2e/awaiting', import.meta.url));
    process.env.BIVIO_E2E_STATE ??= join(tmpdir(), `bivio-d1-${port}`);
    process.env.BIVIO_E2E_KEY = 'a-made-up-key-of-the-tests';
    process.env.BIVIO_E2E_TOTP = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    // The local runtime asks nothing of the network.
    process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
    process.env.WRANGLER_SEND_METRICS = 'false';
  }
  return defineConfig({
    testDir: 'e2e',
    // Behind the worker the servers of the tests start a runtime for each build and pass every file
    // on to it, which the published app does not: the same steps are given longer there.
    ...(worker && { timeout: 60_000, expect: { timeout: 15_000 } }),
    // A walk through a whole book to see that every page fits is the same behind the worker: once is enough.
    testIgnore: worker
      ? [/-fit\.spec\.ts$/]
      : ['opinions.spec.ts', 'waiting-books.spec.ts', /moderation(-still)?\.spec\.ts$/],
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    // Makes the second build the tests of new versions need.
    globalSetup: './e2e/global-setup.ts',
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
      baseURL: address,
      trace: 'retain-on-failure',
      // Nothing of a test reaches the real counter of visits, nor Google, whatever the app does.
      launchOptions: {
        args: [
          '--no-proxy-server',
          `--host-resolver-rules=${['goatcounter.com', 'googlesyndication.com', 'doubleclick.net']
            .map((host) => `MAP *.${host} ~NOTFOUND`)
            .join(', ')}`,
        ],
      },
      // CI installs Playwright's Chromium; on a developer's machine the installed Edge is used.
      ...(process.env.CI ? {} : { channel: 'msedge' }),
    },
    // Playwright starts the server and stops it when the run ends.
    webServer: {
      command: worker
        ? `${build} && node e2e/worker-server.ts ${port}`
        : `${build} && npx vite preview --outDir dist-e2e --base /bivio/ --port ${port} --strictPort`,
      url: address,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  });
}

export default configFor(process.env.BIVIO_E2E_WORKER === '1');
