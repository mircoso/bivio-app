/**
 * Where the visits are counted and from where. It is all that is needed to know whether this copy
 * counts at all, without loading what does the counting.
 */

/**
 * The only address the app asks anything of on its own, besides the adverts of Google where there are
 * any: `https://<code>.goatcounter.com/count`.
 * Empty, the counter is off and no request is ever made.
 */
export const COUNTER_ENDPOINT: string = 'https://bivio.goatcounter.com/count';

/**
 * The addresses of the official site, whose visits are counted: a copy published elsewhere never
 * reaches the counter. The second is where the site is moving to.
 */
export const OFFICIAL_HOSTS: readonly string[] = [
  'bivio.mircoso-apps.workers.dev',
  'bivio.mircoso.com',
];

export interface CounterSettings {
  endpoint: string;
  officialHosts: readonly string[];
}

/** Whether a copy served from a host counts. */
export const countsOn = ({ endpoint, officialHosts }: CounterSettings, hostname: string) =>
  endpoint !== '' && officialHosts.includes(hostname);

/**
 * What this build counts with. Only a published build has the constants; one made for automated
 * tests counts where a test says so in the page before the app starts, and development never.
 */
export function counterSettings(mode: string, page: object): CounterSettings {
  const off = { endpoint: '', officialHosts: OFFICIAL_HOSTS };
  if (mode === 'production') {
    return { endpoint: COUNTER_ENDPOINT, officialHosts: OFFICIAL_HOSTS };
  }
  if (mode === 'e2e') {
    return (page as { bivioTestCounter?: CounterSettings }).bivioTestCounter ?? off;
  }
  return off;
}
