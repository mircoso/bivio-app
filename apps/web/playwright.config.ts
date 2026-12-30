/**
 * End-to-end tests run against a production build made for testing (it honours `?seed=`), served
 * from a folder below the root of the server, as the app must work there too.
 */
import { defineConfig } from '@playwright/test';

// Another copy of the repository may be running its own tests on this machine.
const port = Number(process.env.BIVIO_E2E_PORT ?? 4178);
const address = `http://localhost:${port}/bivio/`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Makes the second build the tests of new versions need.
  globalSetup: './e2e/global-setup.ts',
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: address,
    trace: 'retain-on-failure',
    // CI installs Playwright's Chromium; on a developer's machine the installed Edge is used.
    ...(process.env.CI ? {} : { channel: 'msedge' }),
  },
  // Playwright starts the server and stops it when the run ends.
  webServer: {
    command: `npx vite build --mode e2e --outDir dist-e2e && npx vite preview --outDir dist-e2e --base /bivio/ --port ${port} --strictPort`,
    url: address,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
