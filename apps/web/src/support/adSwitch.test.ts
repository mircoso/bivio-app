import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adSwitch } from './adSwitch';

const asked = vi.fn<typeof fetch>();
const says = (body: unknown, init?: ResponseInit) =>
  asked.mockImplementation(async () => Response.json(body, init));
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

let online: boolean;
let visible: DocumentVisibilityState;
const stops: (() => void)[] = [];
const watch = () => {
  const stop = adSwitch.watch();
  stops.push(stop);
  return stop;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', asked);
  asked.mockReset();
  online = true;
  visible = 'visible';
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
  adSwitch.reset();
  says({ adverts: 'on' });
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  adSwitch.reset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('what the switch says', () => {
  it('is not known, and not asked for, until somebody watches', async () => {
    await pass(120);
    expect(adSwitch.state()).toBe('unknown');
    expect(asked).not.toHaveBeenCalled();

    watch();
    watch();
    expect(adSwitch.state()).toBe('unknown');
    await pass(0);
    expect(adSwitch.state()).toBe('on');
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('is asked of the server of the app, with nothing of the reader and nothing kept', async () => {
    watch();
    const [address, init] = asked.mock.calls[0] as [URL, RequestInit];
    expect(String(address)).toBe(new URL('api/adverts', document.baseURI).href);
    expect(init).toMatchObject({
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
  });

  it.each<[string, () => Promise<Response>]>([
    ['an off', async () => Response.json({ adverts: 'off' })],
    ['another yes', async () => Response.json({ adverts: true })],
    ['another answer', async () => Response.json(['on'])],
    ['nothing', async () => Response.json(null)],
    ['a page', async () => new Response('<!doctype html><title>the app</title>')],
    ['an error, whatever it says', async () => Response.json({ adverts: 'on' }, { status: 500 })],
    ['a missing address', async () => new Response('', { status: 404 })],
    ['no answer', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('is off with %s', async (_name, answer) => {
    asked.mockImplementation(answer);
    watch();
    await pass(0);
    expect(adSwitch.state()).toBe('off');
  });

  it('is off when the answer takes more than five seconds', async () => {
    asked.mockImplementation(
      (_address, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('late')));
        }),
    );
    watch();
    await pass(4.9);
    expect(adSwitch.state()).toBe('unknown');
    await pass(0.2);
    expect(adSwitch.state()).toBe('off');
  });
});

describe('a switch that is turned', () => {
  it('is heard of within a minute, both ways, for as long as somebody watches', async () => {
    const heard = vi.fn();
    const stop = watch();
    const forget = adSwitch.subscribe(heard);
    await pass(0);
    expect(heard).toHaveBeenCalled();
    says({ adverts: 'off' });
    await pass(50);
    expect(adSwitch.state()).toBe('off');
    says({ adverts: 'on' });
    await pass(50);
    expect(adSwitch.state()).toBe('on');
    forget();

    stop();
    const times = asked.mock.calls.length;
    await pass(600);
    expect(asked).toHaveBeenCalledTimes(times);
    // What was said then holds no longer.
    expect(adSwitch.state()).toBe('unknown');
  });

  it('is not asked about again by a screen that comes soon after', async () => {
    const stop = watch();
    await pass(10);
    stop();
    watch();
    await pass(10);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(adSwitch.state()).toBe('on');
    await pass(30);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('is not known to be on while the next answer does not come', async () => {
    watch();
    await pass(0);
    asked.mockImplementation(() => new Promise(() => undefined));
    await pass(54);
    expect(adSwitch.state()).toBe('on');
    await pass(2);
    expect(adSwitch.state()).toBe('unknown');
  });

  it('is heard of in time even where the clock of the device is put back', async () => {
    watch();
    await pass(0);
    says({ adverts: 'off' });
    vi.setSystemTime(Date.now() - 3_600_000);
    // What was said is from a time to come: it holds no longer.
    expect(adSwitch.state()).toBe('unknown');
    await pass(50);
    expect(adSwitch.state()).toBe('off');
    expect(asked).toHaveBeenCalledTimes(2);
    await pass(50);
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it.each<[string, () => void, () => void]>([
    [
      'with no network',
      () => (online = false),
      () => {
        online = true;
        window.dispatchEvent(new Event('online'));
      },
    ],
    [
      'while the page is not seen',
      () => (visible = 'hidden'),
      () => {
        visible = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ])('is not asked about %s, and at once after', async (_name, leave, come) => {
    watch();
    await pass(0);
    leave();
    await pass(600);
    expect(asked).toHaveBeenCalledTimes(1);

    const heard = vi.fn();
    const forget = adSwitch.subscribe(heard);
    says({ adverts: 'off' });
    come();
    // Before the answer: what was on ten minutes ago is not shown in the meantime.
    expect(heard).toHaveBeenCalledTimes(1);
    expect(adSwitch.state()).toBe('unknown');
    await pass(0);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(adSwitch.state()).toBe('off');
    forget();
  });
});

describe('asked once, by who presses a button', () => {
  it('answers, and asks again only when what it knows is old', async () => {
    await expect(adSwitch.now()).resolves.toBe(true);
    says({ adverts: 'off' });
    await expect(adSwitch.now()).resolves.toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
    await pass(50);
    await expect(adSwitch.now()).resolves.toBe(false);
    expect(asked).toHaveBeenCalledTimes(2);
  });
});
