/** The checks the other tests share, checked. */
import { expect } from '@playwright/test';
import { expectAccessible, test } from './fixtures';

test('a page still fading in is looked at once it is there', async ({ page }) => {
  await page.setContent(`<!doctype html><html lang="en"><head><title>Fading</title><style>
    body { background: #fff; color: #000 }
    main { animation: arrive 2s linear }
    button { color: #000; background: #fff; transition: color 2s linear }
    @keyframes arrive { from { opacity: 0.1 } }
    @keyframes turn { to { rotate: 1turn } }
    i { display: inline-block; animation: turn 1s linear infinite }
  </style></head><body><main><h1>Fading in</h1><p>Words that are not all there yet.</p>
  <i aria-hidden="true">*</i></main></body></html>`);

  // What never ends is not waited for.
  await expectAccessible(page, 'a page fading in');

  const opacity = await page.locator('main').evaluate((main) => getComputedStyle(main).opacity);
  expect(opacity).toBe('1');
});
