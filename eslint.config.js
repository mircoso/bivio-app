import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import i18next from 'eslint-plugin-i18next';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Every extension a source file of the engine could have.
const SOURCE_EXTENSIONS = '{ts,mts,cts,tsx,js,mjs,cjs,jsx}';

const ENGINE_BOUNDARY = 'The engine is platform independent: import only its own modules and zod.';

// Forbids every module specifier except local modules and the listed packages,
// including paths that climb out of the package.
const engineImports = (allowedPackages) => [
  'error',
  {
    patterns: [
      {
        regex: `^(?!(?:${allowedPackages.join('|')})$|\\.\\.?/)|\\.\\./\\.\\./|node_modules`,
        message: ENGINE_BOUNDARY,
      },
    ],
  },
];

const KEEPS_DATA = ['localStorage', 'sessionStorage', 'indexedDB', 'caches'];
const GUARDED = 'Ask src/platform/storage.ts: reading this may throw.';

export default defineConfig(
  globalIgnores([
    '**/dist/',
    '**/dist-e2e/',
    '**/coverage/',
    '**/test-results/',
    '**/playwright-report/',
    '**/.wrangler/',
  ]),
  js.configs.recommended,
  tseslint.configs.strict,
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    // Every text a reader sees comes from a language file.
    files: ['apps/web/src/**/*.tsx'],
    ignores: ['apps/web/src/**/*.test.tsx'],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': [
        'error',
        {
          mode: 'jsx-only',
          // A `type` names a kind of action or of list, never a text.
          'object-properties': { exclude: ['type', '[A-Z_-]+'] },
          // Attributes whose values are for the machine, not for the reader.
          'jsx-attributes': {
            exclude: [
              'className',
              'type',
              'key',
              'id',
              'role',
              'lang',
              'dir',
              'href',
              'htmlFor',
              'autoComplete',
              'loading',
              'decoding',
              'kind',
              'data-.+',
              'aria-(controls|describedby|labelledby|live)',
            ],
          },
        },
      ],
    },
  },
  {
    // Reading any of these throws where the reader has forbidden sites to keep data: one module
    // does it, guarded.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: [
      'apps/web/src/platform/storage.ts',
      // The worker: it exists only where its stores of files do.
      'apps/web/src/sw.ts',
      'apps/web/src/**/*.test.{ts,tsx}',
      'apps/web/src/testing/**',
    ],
    rules: {
      'no-restricted-globals': ['error', ...KEEPS_DATA],
      'no-restricted-properties': [
        'error',
        ...['window', 'globalThis', 'self'].flatMap((object) =>
          KEEPS_DATA.map((property) => ({ object, property, message: GUARDED })),
        ),
        { object: 'navigator', property: 'serviceWorker', message: GUARDED },
      ],
    },
  },
  {
    files: [
      '*.js',
      'scripts/*.mjs',
      'drafts/**/*.mjs',
      'stories/*/art/*.mjs',
      'apps/web/*.config.ts',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: [`packages/engine/src/**/*.${SOURCE_EXTENSIONS}`],
    rules: {
      'no-restricted-imports': engineImports(['zod']),
      // Forms that no-restricted-imports does not see.
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: ENGINE_BOUNDARY },
        { selector: 'TSImportType', message: ENGINE_BOUNDARY },
        { selector: 'TSImportEqualsDeclaration', message: ENGINE_BOUNDARY },
        { selector: "CallExpression[callee.name='require']", message: ENGINE_BOUNDARY },
      ],
      '@typescript-eslint/triple-slash-reference': [
        'error',
        { lib: 'never', path: 'never', types: 'never' },
      ],
      // Same seed and same actions must give the same state on every platform.
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded generator.' },
      ],
      // globalThis would be a way around the restrictions on the names above.
      'no-restricted-globals': ['error', 'Date', 'performance', 'crypto', 'Intl', 'globalThis'],
    },
  },
  {
    files: [`packages/engine/src/**/*.test.${SOURCE_EXTENSIONS}`],
    rules: { 'no-restricted-imports': engineImports(['zod', 'vitest']) },
  },
  prettier,
);
