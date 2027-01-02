import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adsense } from './adsense';
import { AD_CLIENT } from './ads';

/** What is put in the head, held back: nothing is ever asked of Google by a test. */
let added: HTMLScriptElement[];

beforeEach(() => {
  vi.useFakeTimers();
  adsense.reset();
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
  it('are opened again once the message can be had, loading what shows it', async () => {
    const show = vi.fn();
    const opened = adsense.review();
    expect(added).toHaveLength(1);
    consentReady(show);
    expect(await opened).toBe(true);
    expect(show).toHaveBeenCalledTimes(1);

    expect(await adsense.review()).toBe(true);
    expect(show).toHaveBeenCalledTimes(2);
    expect(added).toHaveLength(1);
  });

  it('say so when they cannot be, and do not open on their own later', async () => {
    const show = vi.fn();
    const opened = adsense.review();
    vi.advanceTimersByTime(10_000);
    expect(await opened).toBe(false);
    consentReady(show);
    expect(show).not.toHaveBeenCalled();
  });

  it('say so at once with no network or no script', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await adsense.review()).toBe(false);
    expect(added).toEqual([]);
    online.mockReturnValue(true);

    adsense.load();
    added[0]?.onerror?.(new Event('error'));
    expect(await adsense.review()).toBe(false);
  });

  it('are opened again even when the adverts were given up, late or hidden', async () => {
    const show = vi.fn();
    adsense.load();
    vi.advanceTimersByTime(10_000);
    expect(adsense.state()).toBe('failed');
    const late = adsense.review();
    consentReady(show);
    expect(await late).toBe(true);

    adsense.block();
    expect(await adsense.review()).toBe(true);
    expect(show).toHaveBeenCalledTimes(2);
    expect(added).toHaveLength(1);
  });

  it('say so where there is no message to open', async () => {
    const opened = adsense.review();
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
