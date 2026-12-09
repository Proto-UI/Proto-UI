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
});
