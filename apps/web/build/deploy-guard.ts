/**
 * Stands before `npm run deploy`: adverts of the house switched on are published only when whoever
 * publishes says so, with `BIVIO_PUBLISH_ADS=yes`. Those of Google need the number of a unit, which
 * nobody writes by mistake: that is said once, where they are configured.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ADS, type AdProvider } from '../src/support/ads.ts';

export function refusal(provider: AdProvider, env: NodeJS.ProcessEnv): string | null {
  if (provider !== 'house' || env.BIVIO_PUBLISH_ADS === 'yes') {
    return null;
  }
  return `Not published: the adverts are switched on (provider "${provider}" in src/support/ads.ts). If that is meant, publish with BIVIO_PUBLISH_ADS=yes in the environment.`;
}

// Both as they really are: Node resolves a link for the module, not for the name it was asked by.
const real = (path: string) => realpathSync.native(path);
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const why = refusal(ADS.provider, process.env);
  if (why) {
    console.error(why);
    process.exitCode = 1;
  }
}
