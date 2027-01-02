import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adsense } from './adsense';
import { AD_CLIENT } from './ads';
import { adSwitch } from './adSwitch';

/** What is put in the head, held back: nothing is ever asked of Google by a test. */
let added: HTMLScriptElement[];

beforeEach(() => {
  vi.useFakeTimers();
  adsense.reset();
  vi.spyOn(adSwitch, 'state').mockReturnValue('on');
  added = [];
  vi.spyOn(document.head, 'append').mockImplementation((...nodes) => {
    added.push(...(nodes as HTMLScriptElement[]));
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete window.googlefc;
});

/** The part of Google's script that runs what was queued for the message of consent. */
function consentReady(showRevocationMessage: (() => void) | undefined) {
  const fc = window.googlefc as NonNullable<Window['googlefc']>;
  if (showRevocationMessage) {
    fc.showRevocationMessage = showRevocationMessage;
  }
  const queued = fc.callbackQueue as { CONSENT_API_READY: () => void }[];
  const run = (one: { CONSENT_API_READY: () => void }) => one.CONSENT_API_READY();
  queued.splice(0).forEach(run);
  fc.callbackQueue = { push: run };
}

describe("Google's script", () => {
  // Or the wait of one test would give up the script asked for by a later one.
  it('is no longer waited for once things are back as at the start', () => {
    adsense.load();
    vi.advanceTimersByTime(6_000);
    adsense.reset();
    adsense.load();

    vi.advanceTimersByTime(5_000);

    expect(adsense.state()).toBe('loading');
  });

  it('is not asked for until somebody wants it, and then once', () => {
    expect(adsense.state()).toBe('idle');
    expect(added).toEqual([]);

    adsense.load();
    adsense.load();

    expect(added.map(({ src }) => src)).toEqual([
      `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${AD_CLIENT}`,
    ]);
    expect(added[0]).toMatchObject({ async: true, crossOrigin: 'anonymous' });
    expect(adsense.state()).toBe('loading');
  });

  it.each(['off', 'unknown'] as const)(
    'is not asked for by anybody while the switch is %s',
    (said) => {
      vi.spyOn(adSwitch, 'state').mockReturnValue(said);
      adsense.load();
      expect(added).toEqual([]);
      expect(adsense.state()).toBe('idle');
    },
  );

  it('tells who listens that it is there', () => {
    const heard = vi.fn();
    adsense.subscribe(heard);
    adsense.load();
    added[0]?.onload?.(new Event('load'));
    expect(adsense.state()).toBe('ready');
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('is given up when refused, when it never answers and when its adverts are hidden', () => {
    adsense.load();
    added[0]?.onerror?.(new Event('error'));
    expect(adsense.state()).toBe('failed');

    adsense.reset();
    adsense.load();
    vi.advanceTimersByTime(10_000);
    expect(adsense.state()).toBe('failed');
    // Too late: the places are gone by now.
    added[1]?.onload?.(new Event('load'));
    expect(adsense.state()).toBe('failed');

    adsense.reset();
    adsense.load();
    added[2]?.onload?.(new Event('load'));
    adsense.block();
    expect(adsense.state()).toBe('failed');
  });
});

describe('the choices on the adverts', () => {
  /** The screen they are asked for from, which is not left unless a test says so. */
  let left: AbortController;
  let here: AbortSignal;
  beforeEach(() => {
    left = new AbortController();
    here = left.signal;
  });

  it('ask for nothing when the screen they were asked from has been left', async () => {
    left.abort();
    expect(await adsense.review(here)).toBe(false);
    expect(added).toEqual([]);
    expect(window.googlefc).toBeUndefined();
  });

  it('are not opened over another screen, when the message comes late', async () => {
    const show = vi.fn();
    const opened = adsense.review(here);
    left.abort();
    consentReady(show);
    expect(await opened).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });

  it('are opened again once the message can be had, loading what shows it', async () => {
    const show = vi.fn();
    const opened = adsense.review(here);
    expect(added).toHaveLength(1);
    consentReady(show);
    expect(await opened).toBe(true);
    expect(show).toHaveBeenCalledTimes(1);

    expect(await adsense.review(here)).toBe(true);
    expect(show).toHaveBeenCalledTimes(2);
    expect(added).toHaveLength(1);
  });

  it('say so when they cannot be, and do not open on their own later', async () => {
    const show = vi.fn();
    const opened = adsense.review(here);
    vi.advanceTimersByTime(10_000);
    expect(await opened).toBe(false);
    consentReady(show);
    expect(show).not.toHaveBeenCalled();
  });

  it('say so at once with no network or no script', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await adsense.review(here)).toBe(false);
    expect(added).toEqual([]);
    online.mockReturnValue(true);

    adsense.load();
    added[0]?.onerror?.(new Event('error'));
    expect(await adsense.review(here)).toBe(false);
  });

  it('are opened again even when the adverts were given up, late or hidden', async () => {
    const show = vi.fn();
    adsense.load();
    vi.advanceTimersByTime(10_000);
    expect(adsense.state()).toBe('failed');
    const late = adsense.review(here);
    consentReady(show);
    expect(await late).toBe(true);

    adsense.block();
    expect(await adsense.review(here)).toBe(true);
    expect(show).toHaveBeenCalledTimes(2);
    expect(added).toHaveLength(1);
  });

  it('say so where there is no message to open', async () => {
    const opened = adsense.review(here);
    consentReady(undefined);
    expect(await opened).toBe(false);
  });
});

describe('whether the page has the script in it', () => {
  it('is so from when it is asked for, even if it comes late or its adverts are hidden', () => {
    expect(adsense.alive()).toBe(false);
    adsense.load();
    expect(adsense.alive()).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(adsense.alive()).toBe(true);
    adsense.block();
    expect(adsense.alive()).toBe(true);
  });

  it('is not so when it was refused: nothing of it is left', () => {
    adsense.load();
    const remove = vi.spyOn(added[0] as HTMLScriptElement, 'remove');
    added[0]?.onerror?.(new Event('error'));
    expect(adsense.alive()).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
