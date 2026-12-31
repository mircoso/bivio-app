import { describe, expect, it, vi } from 'vitest';
import { deferredCounter, NO_COUNTER, type Counter } from './deferred';
import type { Preference } from './preference';

function preference(over: Partial<Preference> = {}): Preference {
  return {
    browserRefuses: () => false,
    excluded: () => false,
    exclude: () => undefined,
    lasting: () => true,
    ...over,
  };
}

/** A counter that only notes what it is told. */
function noting() {
  const told: string[] = [];
  const counter: Counter = {
    ...NO_COUNTER,
    active: true,
    visit: (installed) => void told.push(`visit ${installed}`),
    installed: () => void told.push('installed'),
    opened: (id) => void told.push(`opened ${id}`),
    ended: (id) => void told.push(`ended ${id}`),
    donate: () => void told.push('donate'),
  };
  return { counter, told };
}

const everything = (counter: Counter) => {
  counter.visit(true);
  counter.installed();
  counter.opened('a');
  counter.ended('a');
  counter.donate();
};

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the counter that is loaded when there is something to count', () => {
  it('is loaded once, and told everything in its order', async () => {
    const { counter, told } = noting();
    const load = vi.fn(() => Promise.resolve(counter));

    everything(deferredCounter({ active: true, preference: preference(), load }));
    await settled();

    expect(load).toHaveBeenCalledTimes(1);
    expect(told).toEqual(['visit true', 'installed', 'opened a', 'ended a', 'donate']);
  });

  it.each([
    ['this copy counts nothing', false, preference()],
    ['the browser refuses', true, preference({ browserRefuses: () => true })],
    ['the reader has said no', true, preference({ excluded: () => true })],
  ])('is not even loaded where %s', async (_case, active, chosen) => {
    const load = vi.fn(() => Promise.resolve(noting().counter));

    everything(deferredCounter({ active, preference: chosen, load }));
    await settled();

    expect(load).not.toHaveBeenCalled();
  });

  it('fails in silence when it cannot be had, and is asked for again the next time', async () => {
    const { counter, told } = noting();
    const load = vi
      .fn<() => Promise<Counter>>()
      .mockRejectedValueOnce(new Error('no network'))
      .mockResolvedValue(counter);
    const deferred = deferredCounter({ active: true, preference: preference(), load });

    deferred.donate();
    await settled();
    deferred.opened('b');
    await settled();

    expect(told).toEqual(['opened b']);
  });

  it('answers of the choice of the reader without being loaded', () => {
    const load = vi.fn(() => Promise.resolve(noting().counter));
    const exclude = vi.fn();
    const deferred = deferredCounter({
      active: true,
      preference: preference({ excluded: () => true, lasting: () => false, exclude }),
      load,
    });

    deferred.exclude(false);

    expect(exclude).toHaveBeenCalledWith(false);
    expect([deferred.excluded(), deferred.lasting(), deferred.browserRefuses()]).toEqual([
      true,
      false,
      false,
    ]);
    expect(load).not.toHaveBeenCalled();
  });
});
