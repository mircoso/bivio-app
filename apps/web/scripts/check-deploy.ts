/**
 * What is looked at before publishing: that the database of the opinions has been created and its
 * id written in the configuration. Publishing without it would leave the opinions broken.
 *
 *   node scripts/check-deploy.ts [wrangler.jsonc]
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Configured {
  d1_databases?: { binding?: string; database_id?: string }[];
}

export function problemsBeforeDeploy(text: string): string[] {
  const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', text) as {
    config?: Configured;
    error?: unknown;
  };
  const id = config?.d1_databases?.find(({ binding }) => binding === 'DB')?.database_id ?? '';
  return error === undefined && ID.test(id) && /[1-9a-f]/i.test(id)
    ? []
    : [
        'The database of the opinions is not set up (database_id in wrangler.jsonc). Create it with ' +
          '"npx wrangler d1 create bivio --jurisdiction=eu" (the jurisdiction cannot be changed ' +
          'later), put its id there, and apply the migrations with ' +
          '"npx wrangler d1 migrations apply bivio --remote".',
      ];
}

// Both as they really are: run through a link, it must not find itself only imported.
const real = (path: string) => realpathSync.native(path);
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const file = process.argv[2] ?? fileURLToPath(new URL('../wrangler.jsonc', import.meta.url));
  const problems = problemsBeforeDeploy(readFileSync(file, 'utf8'));
  if (problems.length > 0) {
    console.error(`Nothing was published.\n${problems.join('\n')}`);
    process.exit(1);
  }
}
