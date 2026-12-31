import { describe, expect, it } from 'vitest';
import { createCounter, type CountedWindow, type CounterEnvironment } from './counter';
import { NO_COUNTER } from './deferred';
import { COUNTER_ENDPOINT, counterSettings, OFFICIAL_HOSTS } from './settings';

const ENDPOINT = 'https://counter.test/count';
const HOST = OFFICIAL_HOSTS[0] as string;

function kept() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

const refusing = {
  getItem: () => {
    throw new DOMException('no', 'SecurityError');
  },
  setItem: () => {
    throw new DOMException('no', 'SecurityError');
  },
  removeItem: () => {
    throw new DOMException('no', 'SecurityError');
  },
};

interface Device {
  hostname?: string;
  referrer?: string;
  navigator?: CountedWindow['navigator'];
  doNotTrack?: string;
}

function windowOf({ hostname = HOST, referrer = '', ...rest }: Device): CountedWindow {
  return {
    location: { hostname, origin: `https://${hostname}` },
    navigator: rest.navigator ?? { onLine: true },
    document: { referrer },
    ...(rest.doNotTrack === undefined ? {} : { doNotTrack: rest.doNotTrack }),
  };
}

function counting(over: Partial<CounterEnvironment> & Device = {}) {
  const sent: string[] = [];
  const storage = over.storage === undefined ? kept() : over.storage;
  const counter = createCounter({
    endpoint: ENDPOINT,
    officialHosts: OFFICIAL_HOSTS,
    window: windowOf(over),
    send: (address) => void sent.push(address),
    ...over,
    storage,
  });
  return { counter, sent, storage };
}

/** What a request says, its random token aside. */
function said(address: string): Record<string, string> {
  const url = new URL(address);
  expect(`${url.origin}${url.pathname}`).toBe(ENDPOINT);
  const params = Object.fromEntries(url.searchParams);
  expect(params.rnd).toMatch(/^[a-z0-9]+$/);
  delete params.rnd;
  return params;
}

const everything = (counter: ReturnType<typeof counting>['counter']) => {
  counter.visit(false);
  counter.installed();
  counter.opened('glasshouse-night');
  counter.ended('glasshouse-night');
  counter.donate();
};

describe('what is counted', () => {
  it('is a visit, told apart for the installed app', () => {
    const web = counting();
    web.counter.visit(false);
    const app = counting();
    app.counter.visit(true);

    expect(web.sent.map(said)).toEqual([{ p: '/bivio/', t: 'Web page' }]);
    expect(app.sent.map(said)).toEqual([{ p: '/bivio/installed-app', t: 'Installed app' }]);
  });

  it('is the installing, a book opened, an ending reached and the donate link', () => {
    const { counter, sent } = counting();

    counter.installed();
    counter.opened('glasshouse-night');
    counter.ended('glasshouse-night');
    counter.donate();

    const event = (name: string) => ({
      p: `/bivio/${name}`,
      t: `/bivio/${name}`,
      e: 'true',
    });
    expect(sent.map(said)).toEqual([
      event('install'),
      event('open/glasshouse-night'),
      event('ending/glasshouse-night'),
      event('donate'),
    ]);
  });

  it('keeps the id of a book inside its own parameter', () => {
    const { counter, sent } = counting();

    counter.opened('a&r=x#y');

    expect(said(sent[0] as string)).toEqual({
      p: '/bivio/open/a&r=x#y',
      t: '/bivio/open/a&r=x#y',
      e: 'true',
    });
  });

  it('tells where a visit came from by its origin alone, and with the visit only', () => {
    const { counter, sent } = counting({ referrer: 'https://news.example.org/a/page?who=ada' });

    everything(counter);

    expect(said(sent[0] as string).r).toBe('https://news.example.org');
    expect(sent.slice(1).filter((one) => new URL(one).searchParams.has('r'))).toEqual([]);
  });

  it('says nothing of the screen', () => {
    const { counter, sent } = counting();

    everything(counter);

    expect(sent.flatMap((one) => [...new URL(one).searchParams.keys()])).not.toContain('s');
  });

  it.each([
    ['there is none', ''],
    ['it is the app itself', `https://${HOST}/nowhere`],
    ['it is the app at its other address', `https://${OFFICIAL_HOSTS[1]}/`],
    ['it is no address', 'not an address'],
    ['it is no web page', 'android-app://com.example/'],
  ])('tells no origin where %s', (_case, referrer) => {
    const { counter, sent } = counting({ referrer });

    counter.visit(false);

    expect(said(sent[0] as string)).not.toHaveProperty('r');
  });
});

describe('the official site', () => {
  it('is at these addresses only', () => {
    expect(OFFICIAL_HOSTS).toEqual(['bivio.mircoso-apps.workers.dev', 'bivio.mircoso.com']);
  });

  it.each(OFFICIAL_HOSTS)('counts at %s', (hostname) => {
    const { counter, sent } = counting({ hostname });

    counter.visit(false);

    expect(counter.active).toBe(true);
    expect(sent).toHaveLength(1);
  });
});

describe('the counter stays silent', () => {
  const silent = (over: Parameters<typeof counting>[0]) => {
    const { counter, sent } = counting(over);
    everything(counter);
    expect(sent).toEqual([]);
    return counter;
  };

  it('with no endpoint, on the official site too', () => {
    expect(silent({ endpoint: '' }).active).toBe(false);
  });

  it.each([
    'localhost',
    '127.0.0.1',
    'example.org',
    'mircoso.com',
    `copy.${HOST}`,
    'x.bivio.mircoso.com',
    'bivio.mircoso.com.example.org',
  ])('on %s', (hostname) => {
    expect(silent({ hostname }).active).toBe(false);
  });

  it.each<[string, Device]>([
    ['Do Not Track', { navigator: { onLine: true, doNotTrack: '1' } }],
    ['Do Not Track said as yes', { navigator: { onLine: true, doNotTrack: 'yes' } }],
    ['Do Not Track on the window', { doNotTrack: '1' }],
    ['Global Privacy Control', { navigator: { onLine: true, globalPrivacyControl: true } }],
  ])('where the browser sends %s', (_case, device) => {
    expect(silent(device).browserRefuses()).toBe(true);
  });

  it('counts where the browser says nothing against it', () => {
    const { counter, sent } = counting({
      navigator: { onLine: true, doNotTrack: '0', globalPrivacyControl: false },
    });

    counter.visit(false);

    expect(counter.active).toBe(true);
    expect(counter.browserRefuses()).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('with no network, and sends nothing of it later', () => {
    const navigator = { onLine: false };
    const { counter, sent } = counting({ navigator });

    everything(counter);
    navigator.onLine = true;
    counter.donate();

    expect(sent.map((one) => said(one).p)).toEqual(['/bivio/donate']);
  });
});

describe('the switch of the reader', () => {
  it('stops the counting, is kept on the device and can be turned back', () => {
    const storage = kept();
    const first = counting({ storage });
    expect(first.counter.excluded()).toBe(false);

    first.counter.exclude(true);
    expect(first.counter.lasting()).toBe(true);
    everything(first.counter);
    const later = counting({ storage });
    everything(later.counter);

    expect(first.sent).toEqual([]);
    expect(later.counter.excluded()).toBe(true);
    expect(later.sent).toEqual([]);

    later.counter.exclude(false);
    later.counter.donate();
    expect(later.sent).toHaveLength(1);
    expect(counting({ storage }).counter.excluded()).toBe(false);
  });

  it('is heard of from another window', () => {
    const storage = kept();
    const { counter, sent } = counting({ storage });

    counting({ storage }).counter.exclude(true);
    counter.donate();

    expect(sent).toEqual([]);
  });

  it.each([
    ['there is no storage', null],
    ['the storage throws', refusing],
    [
      'the storage is full',
      {
        getItem: () => null,
        setItem: () => {
          throw new DOMException('full', 'QuotaExceededError');
        },
        removeItem: () => undefined,
      },
    ],
  ])('lasts the visit where %s, and then the default applies', (_case, storage) => {
    const { counter, sent } = counting({ storage });
    counter.donate();
    expect(sent).toHaveLength(1);

    counter.exclude(true);
    counter.donate();

    expect(counter.lasting()).toBe(false);
    expect(counter.excluded()).toBe(true);
    expect(sent).toHaveLength(1);
    expect(counting({ storage }).counter.excluded()).toBe(false);
  });
});

describe('counting never gets in the way', () => {
  it('does not throw when the request cannot be made', () => {
    const { counter } = counting({
      send: () => {
        throw new Error('blocked');
      },
    });

    expect(() => everything(counter)).not.toThrow();
  });

  it('does not throw on a browser that gives none of what is read', () => {
    const odd = { ...windowOf({}) };
    Object.defineProperty(odd, 'navigator', {
      get: () => {
        throw new Error('no navigator');
      },
    });
    const { counter, sent } = counting({ window: odd });

    expect(() => everything(counter)).not.toThrow();
    expect(sent).toEqual([]);
  });

  it('asks for a picture, which the page does not wait for', () => {
    const asked: string[] = [];
    const original = window.Image;
    window.Image = class {
      set src(address: string) {
        asked.push(address);
      }
    } as unknown as typeof Image;
    try {
      const counter = createCounter({
        endpoint: ENDPOINT,
        officialHosts: OFFICIAL_HOSTS,
        window: windowOf({}),
        storage: null,
      });
      counter.donate();
    } finally {
      window.Image = original;
    }

    expect(asked.map((one) => said(one).p)).toEqual(['/bivio/donate']);
  });

  it('is nothing at all where none is given', () => {
    expect(NO_COUNTER.active).toBe(false);
    expect(() => everything(NO_COUNTER)).not.toThrow();
    expect(NO_COUNTER.excluded()).toBe(false);
  });
});

describe('what a build counts with', () => {
  const override = { bivioTestCounter: { endpoint: ENDPOINT, officialHosts: ['localhost'] } };

  it('has one address, that of the site of the app on GoatCounter', () => {
    expect(COUNTER_ENDPOINT).toBe('https://mircoso.goatcounter.com/count');
  });

  /** A counter as a build makes it, on a host; what it would ask is taken note of, never asked. */
  function built(mode: string, hostname: string) {
    const asked: URL[] = [];
    const counter = createCounter({
      ...counterSettings(mode, {}),
      window: windowOf({ hostname }),
      storage: kept(),
      send: (address) => void asked.push(new URL(address)),
    });
    counter.visit(false);
    counter.visit(true);
    counter.installed();
    counter.opened('glasshouse-night');
    counter.ended('glasshouse-night');
    counter.donate();
    return asked;
  }

  it('asks that address only, from a published build on the official site', () => {
    const asked = built('production', HOST);

    expect(new Set(asked.map(({ origin, pathname }) => origin + pathname))).toEqual(
      new Set([COUNTER_ENDPOINT]),
    );
    expect(asked.map(({ searchParams }) => searchParams.get('p'))).toEqual([
      '/bivio/',
      '/bivio/installed-app',
      '/bivio/install',
      '/bivio/open/glasshouse-night',
      '/bivio/ending/glasshouse-night',
      '/bivio/donate',
    ]);
  });

  it.each([
    ['production', 'localhost'],
    ['production', 'example.org'],
    ['development', HOST],
    ['test', HOST],
    ['e2e', HOST],
  ])('asks nothing from a %s build on %s', (mode, hostname) => {
    expect(built(mode, hostname)).toEqual([]);
  });

  it('is the constants in a published build, whatever the page says', () => {
    expect(counterSettings('production', override)).toEqual({
      endpoint: COUNTER_ENDPOINT,
      officialHosts: OFFICIAL_HOSTS,
    });
  });

  it('is nothing while developing', () => {
    expect(counterSettings('development', override).endpoint).toBe('');
  });

  it('is nothing in a build for tests, unless a test says where', () => {
    expect(counterSettings('e2e', {}).endpoint).toBe('');
    expect(counterSettings('e2e', override)).toEqual(override.bivioTestCounter);
  });
});
