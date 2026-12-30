import { describe, expect, it, vi } from 'vitest';
import { createInstall, isIos, isStandalone, type InstallEnvironment } from './install';

/** The event browsers that can install the app send, with what the reader then answers. */
function offer(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  return Object.assign(event, {
    prompt: vi.fn(async () => undefined),
    userChoice: Promise.resolve({ outcome }),
  });
}

function environment(changes: Partial<InstallEnvironment> = {}): InstallEnvironment {
  localStorage.clear();
  return {
    target: new EventTarget(),
    standalone: false,
    ios: false,
    storage: localStorage,
    ...changes,
  };
}

describe('the invitation to install the app', () => {
  it('waits for the browser to say that it can', () => {
    const env = environment();
    const install = createInstall(env);
    expect(install.snapshot()).toBe('hidden');

    const event = offer();
    env.target.dispatchEvent(event);

    expect(install.snapshot()).toBe('offer');
    // The browser's own banner gives way to the invitation in the page.
    expect(event.defaultPrevented).toBe(true);
  });

  it('opens the dialog of the browser, once', async () => {
    const env = environment();
    const install = createInstall(env);
    const event = offer();
    env.target.dispatchEvent(event);

    await install.accept();
    await install.accept();

    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(install.snapshot()).toBe('hidden');
  });

  it('can be put away for good', () => {
    const env = environment();
    const install = createInstall(env);
    env.target.dispatchEvent(offer());

    install.dismiss();

    expect(install.snapshot()).toBe('hidden');
    const later = createInstall(env);
    const event = offer();
    env.target.dispatchEvent(event);
    expect(later.snapshot()).toBe('hidden');
    expect(event.defaultPrevented).toBe(false);
  });

  it('explains how on iOS, where the browser offers nothing', () => {
    const install = createInstall(environment({ ios: true }));

    expect(install.snapshot()).toBe('ios');
    install.dismiss();
    expect(install.snapshot()).toBe('hidden');
    expect(createInstall({ ...environment({ ios: true }), storage: localStorage }).snapshot()).toBe(
      'ios',
    );
  });

  it('is never shown in the installed app', () => {
    const env = environment({ standalone: true, ios: true });
    const install = createInstall(env);

    env.target.dispatchEvent(offer());

    expect(install.snapshot()).toBe('hidden');
  });

  it('goes away when the app gets installed by other means', () => {
    const env = environment();
    const install = createInstall(env);
    const heard = vi.fn();
    env.target.dispatchEvent(offer());
    install.subscribe(heard);

    env.target.dispatchEvent(new Event('appinstalled'));

    expect(install.snapshot()).toBe('hidden');
    expect(heard).toHaveBeenCalled();
  });

  it('works where nothing can be remembered', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const install = createInstall(environment({ ios: true, storage: blocked }));

    expect(install.snapshot()).toBe('ios');
    install.dismiss();
    expect(install.snapshot()).toBe('hidden');
  });
});

describe('where the app is running', () => {
  const media = (matching: string) => (query: string) => ({ matches: query.includes(matching) });

  it('is installed in a window of its own, or from the home screen of iOS', () => {
    expect(isStandalone({ matchMedia: media('standalone'), navigator: {} })).toBe(true);
    expect(isStandalone({ matchMedia: media('minimal-ui'), navigator: {} })).toBe(true);
    expect(isStandalone({ matchMedia: media('nothing'), navigator: { standalone: true } })).toBe(
      true,
    );
    expect(isStandalone({ matchMedia: media('browser'), navigator: {} })).toBe(false);
  });

  it('is on iOS also on an iPad that calls itself a Mac', () => {
    const agent = (userAgent: string, maxTouchPoints = 0) => ({ userAgent, maxTouchPoints });

    expect(isIos(agent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'))).toBe(true);
    expect(isIos(agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5))).toBe(true);
    expect(isIos(agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'))).toBe(false);
    expect(isIos(agent('Mozilla/5.0 (Linux; Android 15)', 5))).toBe(false);
  });
});
