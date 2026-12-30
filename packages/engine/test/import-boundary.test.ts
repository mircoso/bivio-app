import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const eslint = new ESLint({ cwd: repositoryRoot });

// Only the rules that guard the boundary count: unrelated findings in a probe must not satisfy a case.
const BOUNDARY_RULES = new Set([
  'no-restricted-imports',
  'no-restricted-syntax',
  'no-restricted-globals',
  'no-restricted-properties',
  '@typescript-eslint/triple-slash-reference',
]);

async function lintAsEngineSource(code: string, file = 'probe.ts'): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `packages/engine/src/${file}` });
  return (result?.messages ?? [])
    .filter((message) => message.fatal || BOUNDARY_RULES.has(message.ruleId ?? ''))
    .map((message) => message.ruleId ?? message.message);
}

// The first run loads ESLint and its configuration, which can take longer than the default timeout.
describe('engine import boundary', { timeout: 60_000 }, () => {
  it.each([
    ['a UI framework', "import React from 'react';\nexport const r = React;\n"],
    ['a subpath of a UI package', "import { createRoot } from 'react-dom/client';\ncreateRoot;\n"],
    ['a Node built-in', "import { readFileSync } from 'node:fs';\nreadFileSync;\n"],
    ['a type-only import', "import type { FC } from 'react';\nexport type C = FC;\n"],
    ['a re-export', "export { useState } from 'react';\n"],
    ['a side-effect import', "import 'react';\n"],
    ['a dynamic import', "export const load = () => import('react');\n"],
    ['an inline type import', "export type C = import('react').FC;\n"],
    ['a require call', "declare const require: (id: string) => unknown;\nrequire('react');\n"],
    ['an import-require', "import react = require('react');\nexport const r = react;\n"],
    ['a reach into another package', "import { App } from '../../../apps/web/src/App';\nApp;\n"],
    ['a reach into node_modules', "import x from '../node_modules/react';\nx;\n"],
    ['a reference directive', '/// <reference lib="dom" />\nexport const x = 1;\n'],
  ])('rejects %s', async (_label, code) => {
    expect(await lintAsEngineSource(code)).not.toEqual([]);
  });

  it.each([
    ['ambient randomness', 'export const r = Math.random();\n'],
    ['the wall clock', 'export const now = Date.now();\n'],
  ])('rejects %s, which would break determinism', async (_label, code) => {
    expect(await lintAsEngineSource(code)).not.toEqual([]);
  });

  const esm = "import React from 'react';\nexport const r = React;\n";
  const commonJs = "const React = require('react');\nmodule.exports = React;\n";

  it.each([
    ['ts', esm, 'no-restricted-imports'],
    ['mts', esm, 'no-restricted-imports'],
    ['cts', esm, 'no-restricted-imports'],
    ['tsx', esm, 'no-restricted-imports'],
    ['js', esm, 'no-restricted-imports'],
    ['mjs', esm, 'no-restricted-imports'],
    ['jsx', esm, 'no-restricted-imports'],
    ['cjs', commonJs, 'no-restricted-syntax'],
  ])('applies to .%s files', async (extension, code, rule) => {
    expect(await lintAsEngineSource(code, `probe.${extension}`)).toContain(rule);
  });

  it.each([['globalThis.Date.now()'], ['globalThis.Math.random()'], ["globalThis['process']"]])(
    'rejects %s, which goes around the other rules',
    async (expression) => {
      expect(await lintAsEngineSource(`export const x = ${expression};\n`)).toContain(
        'no-restricted-globals',
      );
    },
  );

  it('accepts relative modules and the schema library', async () => {
    const code = "import { z } from 'zod';\nimport { other } from './other';\nother(z);\n";

    expect(await lintAsEngineSource(code)).toEqual([]);
  });

  it('lets engine tests use the test runner, but not UI packages', async () => {
    const runner = "import { it } from 'vitest';\nit('x', () => {});\n";
    const ui = "import React from 'react';\nexport const r = React;\n";

    expect(await lintAsEngineSource(runner, 'probe.test.ts')).toEqual([]);
    expect(await lintAsEngineSource(ui, 'probe.test.ts')).not.toEqual([]);
  });
});
