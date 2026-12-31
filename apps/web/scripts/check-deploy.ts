/**
 * What is looked at before publishing: that the database of the opinions has been created and its
 * id written in the configuration. Publishing without it would leave the opinions broken. That the
 * moderation page has no key, or no codes, is only said: without them there is no such page, and the
 * rest works.
 *
 *   node scripts/check-deploy.ts [wrangler.jsonc]
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { secretNames, wrangler } from './wrangler.ts';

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

/** What to say of the secrets of the moderation page; `secrets` gives what `wrangler secret list` does. */
export async function moderationWarning(secrets: () => Promise<string>): Promise<string | null> {
  try {
    const names = secretNames(await secrets());
    const missing = [
      ...(names.includes('MODERATION_KEY')
        ? []
        : [
            'its key ("npx wrangler secret put MODERATION_KEY" in apps/web, with a key of 16 ' +
              'characters or more)',
          ]),
      ...(names.includes('MODERATION_TOTP')
        ? []
        : [
            'the codes of the authenticator app ("npm run moderation:enroll", in your own terminal)',
          ]),
    ];
    return missing.length === 0
      ? null
      : `There will be no moderation page until these are set: ${missing.join(' and ')}.`;
  } catch {
    return 'Whether the secrets of the moderation page are set could not be checked. It is published all the same.';
  }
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
  // Another configuration is one being tried: nothing is asked of the network for it.
  if (process.argv[2] === undefined) {
    const warning = await moderationWarning(() =>
      wrangler(['secret', 'list', '--config', file, '--format', 'json'], { timeout: 60_000 }),
    );
    if (warning) {
      console.warn(`Warning: ${warning}`);
    }
  }
}
