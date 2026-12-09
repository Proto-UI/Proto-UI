import { describe, expect, it, vi } from 'vitest';
import { PreferenceObserver, type WebPreferenceSource } from '../src/web';

const reducedMotion = (value: 'reduce' | 'no-preference'): WebPreferenceSource => ({
  get: () => value,
  subscribe: () => () => {},
});

describe('PreferenceObserver lifecycle', () => {
  it('republishes unchanged values after abort and reconnect', () => {
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const root = document.createElement('div');
    const published: string[][] = [];
    const publish = (values: readonly string[]) => published.push([...values]);
    const source = reducedMotion('reduce');
    const first = new AbortController();
    observer.attach(root, first.signal, publish, source);
    first.abort();

    const second = new AbortController();
    observer.attach(root, second.signal, publish, source);

    expect(published).toEqual([['reduce'], ['reduce']]);
    second.abort();
  });

  it('preserves a newer value when publish triggers a reentrant source update', () => {
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const root = document.createElement('div');
    const published: string[][] = [];
    const sourceA = reducedMotion('reduce');
    const sourceB = reducedMotion('no-preference');
    let switched = false;
    const life = new AbortController();
    observer.attach(
      root,
      life.signal,
      (values) => {
        published.push([...values]);
        if (!switched) {
          switched = true;
          observer.update(sourceB);
        }
      },
      sourceA
    );

    observer.update(sourceA);

    expect(published).toEqual([['reduce'], ['no-preference'], ['reduce']]);
    life.abort();
  });

  it('unsubscribes from the previous source on teardown', () => {
    const unsubscribe = vi.fn();
    const source: WebPreferenceSource = {
      get: () => 'reduce',
      subscribe: () => unsubscribe,
    };
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const life = new AbortController();
    observer.attach(document.createElement('div'), life.signal, () => {}, source);

    life.abort();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('clears detached custom source on teardown so get() does not keep reading it', () => {
    let getCalls = 0;
    const source: WebPreferenceSource = {
      get: () => {
        getCalls++;
        return 'reduce';
      },
      subscribe: () => () => {},
    };
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const life = new AbortController();
    observer.attach(document.createElement('div'), life.signal, () => {}, source);
    expect(observer.get('preference.reducedMotion')).toBe('reduce');
    const callsBeforeAbort = getCalls;

    life.abort();

    expect(observer.get('preference.reducedMotion')).toBe('unknown');
    expect(getCalls).toBe(callsBeforeAbort);
  });

  it('unsubscribes superseded source when subscribe() reentrantly triggers update() or abort()', () => {
    const unsubA = vi.fn();
    const unsubB = vi.fn();
    const unsubC = vi.fn();
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const root = document.createElement('div');
    const published: string[][] = [];
    const life = new AbortController();

    const sourceB: WebPreferenceSource = {
      get: () => 'no-preference',
      subscribe: () => unsubB,
    };
    let notifyA: (() => void) | undefined;
    const sourceA: WebPreferenceSource = {
      get: () => 'reduce',
      subscribe: (_keys, invalidate) => {
        notifyA = invalidate;
        // Synchronously notify during subscribe, triggering publish -> observer.update(sourceB).
        invalidate();
        return unsubA;
      },
    };

    let switched = false;
    observer.attach(
      root,
      life.signal,
      (values) => {
        published.push([...values]);
        if (!switched) {
          switched = true;
          observer.update(sourceB);
        }
      },
      sourceA
    );

    // sourceA was superseded during its own subscribe(), so unsubA must be called immediately
    // and unsubB must remain owned until abort.
    expect(unsubA).toHaveBeenCalledTimes(1);
    expect(unsubB).toHaveBeenCalledTimes(0);
    // Stale callback from sourceA must be ignored.
    notifyA?.();
    expect(published).toEqual([['reduce'], ['no-preference']]);

    life.abort();
    expect(unsubA).toHaveBeenCalledTimes(1);
    expect(unsubB).toHaveBeenCalledTimes(1);

    // Reentrant abort() directly inside subscribe() must immediately call returned unsubscribe.
    const life2 = new AbortController();
    const sourceC: WebPreferenceSource = {
      get: () => 'reduce',
      subscribe: () => {
        life2.abort();
        return unsubC;
      },
    };
    observer.attach(root, life2.signal, () => {}, sourceC);
    expect(unsubC).toHaveBeenCalledTimes(1);
  });

  it('prevents double-unsubscribe and leaked subscriptions when unsubscribe reentrantly calls update()', () => {
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const root = document.createElement('div');
    const life = new AbortController();
    const unsubC = vi.fn();
    const subscribeC = vi.fn(() => unsubC);
    const sourceC: WebPreferenceSource = {
      get: () => 'no-preference',
      subscribe: subscribeC,
    };
    const sourceB: WebPreferenceSource = {
      get: () => 'reduce',
      subscribe: vi.fn(() => () => {}),
    };
    const unsubA = vi.fn(() => {
      observer.update(sourceC);
    });
    const sourceA: WebPreferenceSource = {
      get: () => 'reduce',
      subscribe: () => unsubA,
    };

    observer.attach(root, life.signal, () => {}, sourceA);
    observer.update(sourceB);

    expect(unsubA).toHaveBeenCalledTimes(1);
    expect(subscribeC).toHaveBeenCalledTimes(1);
    expect(unsubC).toHaveBeenCalledTimes(0);

    life.abort();
    expect(unsubC).toHaveBeenCalledTimes(1);
  });

  it('preserves a newer reentrant attach() invoked from the previous unsubscribe during re-attach', () => {
    const observer = new PreferenceObserver(['preference.reducedMotion']);
    const root = document.createElement('div');
    const life1 = new AbortController();
    const life2 = new AbortController();
    const life3 = new AbortController();
    const unsubB = vi.fn();
    const unsubC = vi.fn();
    const subscribeB = vi.fn(() => unsubB);
    const sourceB: WebPreferenceSource = { get: () => 'reduce', subscribe: subscribeB };
    const sourceC: WebPreferenceSource = { get: () => 'no-preference', subscribe: () => unsubC };
    const published: string[][] = [];
    const sourceA: WebPreferenceSource = {
      get: () => 'reduce',
      subscribe: () => () => {
        observer.attach(root, life3.signal, (v) => published.push([...v]), sourceC);
      },
    };

    observer.attach(root, life1.signal, () => {}, sourceA);
    observer.attach(root, life2.signal, () => {}, sourceB);

    expect(subscribeB).not.toHaveBeenCalled();
    expect(published).toEqual([['no-preference']]);
    expect(observer.get('preference.reducedMotion')).toBe('no-preference');

    life3.abort();
    expect(unsubC).toHaveBeenCalledTimes(1);
  });
});
