// @vitest-environment node
// The code is under the AGPL, the books are not: both must be said where one would look.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url));
const text = (path: string) => root(path).toString('utf8');

/** The checksum of the official text of the GNU Affero General Public License, version 3. */
const AGPL_SHA256 = '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0';

describe('the version of the app', () => {
  it('is one a reader can tell from the next', () => {
    expect((JSON.parse(text('apps/web/package.json')) as { version: string }).version).toBe(
      '0.1.0',
    );
  });
});

describe('the licence of the code', () => {
  it('is the official text of the AGPL, unchanged', () => {
    expect(createHash('sha256').update(root('LICENSE')).digest('hex')).toBe(AGPL_SHA256);
  });

  it.each([
    'package.json',
    'apps/web/package.json',
    'packages/engine/package.json',
    'packages/story-check/package.json',
  ])('is declared by %s', (path) => {
    expect((JSON.parse(text(path)) as { license?: string }).license).toBe('AGPL-3.0-or-later');
  });

  it.each([
    'apps/web/index.html',
    'apps/web/moderation.html',
    'apps/web/src/main.tsx',
    'apps/web/src/moderation/main.tsx',
  ])('heads %s', (path) => {
    const head = text(path).slice(0, 400);
    expect(head).toContain('Copyright (C) 2026 Mirco Solato');
    expect(head).toContain('AGPL-3.0-or-later');
  });

  it('is explained in the README, with how to support the project', () => {
    const readme = text('README.md');
    expect(readme).toMatch(/^## Support the project$/m);
    expect(readme).toContain('https://ko-fi.com/mircoso');
    expect(readme).not.toContain('paypal.me');
    expect(readme).toMatch(/^## License$/m);
    expect(readme).toContain('CONTENT-LICENSE.md');
  });

  it('does not cover the books, whose rights are reserved wherever their material is', () => {
    const notice = text('CONTENT-LICENSE.md');
    expect(notice).toMatch(/all rights reserved/i);
    expect(notice).toContain('`stories/`');
    expect(notice).toMatch(/quoted or summarised/);
    for (const document of [notice, text('README.md')]) {
      expect(document.replace(/\s+/g, ' ')).toMatch(/wherever (it is|they are)/);
    }
  });
});
