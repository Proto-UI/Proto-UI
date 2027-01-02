import { describe, expect, it, vi } from 'vitest';
import {
  colorSchemeObserver,
  createDefaultWebPreferenceSource,
  PreferenceObserver,
  type WebPreferenceSource,
} from '../src/web';

const reducedMotion = (value: 'reduce' | 'no-preference'): WebPreferenceSource => ({
  get: () => value,
  subscribe: () => () => {},
});

describe('PreferenceObserver lifecycle', () => {
  it('无元素根更新偏好来源，旧信号不能终止新订阅', () => {
    for (const observer of [
      new PreferenceObserver(['preference.colorScheme']),
      colorSchemeObserver(),
    ]) {
      const values: string[] = [];
      const first = new AbortController();
      const next = new AbortController();
      const off = vi.fn();
      const source = (value: 'dark' | 'light'): WebPreferenceSource => ({
        get: () => value,
        subscribe: () => off,
      });
      const publish = (snapshot: readonly string[]) => values.push(snapshot[0]!);
      observer.attach(null, first.signal, publish, source('dark'));
      observer.update(source('light'));
      observer.attach(null, next.signal, publish, source('dark'));
      first.abort();
      observer.update(source('light'));
      next.abort();
      observer.update(source('dark'));
      expect(values).toEqual(['dark', 'light', 'dark', 'light']);
      expect(off).toHaveBeenCalledTimes(4);
    }
  });

  it('derives default preference.viewport from layout width and follows resize', async () => {
    const listeners = new Set<() => void>();
    const view = {
      innerWidth: 767,
      addEventListener: (event: string, fn: () => void) => {
        if (event === 'resize') listeners.add(fn);
      },
      removeEventListener: (event: string, fn: () => void) => {
        if (event === 'resize') listeners.delete(fn);
      },
    };
    const doc = { defaultView: view } as unknown as Document;
    const source = createDefaultWebPreferenceSource(undefined, doc)!;
    const listener = vi.fn();
    expect(source.get('preference.viewport')).toBe('unknown');
    const off = source.subscribe(['preference.viewport'], listener);
    expect(source.get('preference.viewport')).toBe('compact');
    const second = source.subscribe(['preference.viewport'], vi.fn());
    expect(listeners.size).toBe(1);
    const resize = [...listeners][0]!;
    view.innerWidth = 768;
    resize();
    expect(listener).not.toHaveBeenCalled();
    for (const fn of listeners) fn();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.get('preference.viewport')).toBe('wide');
    for (const width of [-1, NaN, Infinity]) {
      view.innerWidth = width;
      expect(source.get('preference.viewport')).toBe('unknown');
    }
    view.innerWidth = 0;
    expect(source.get('preference.viewport')).toBe('compact');
    resize();
    off();
    expect(listeners.size).toBe(1);
    second();
    expect(listeners.size).toBe(0);
    expect(source.get('preference.viewport')).toBe('unknown');
    const release = source.subscribe(['preference.viewport'], listener);
    view.innerWidth = 800;
    resize();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    release();
  });

  it('fails closed when resize observation cannot be acquired', () => {
    const doc = { defaultView: { innerWidth: 1024 } } as unknown as Document;
    const source = createDefaultWebPreferenceSource(undefined, doc)!;
    const off = source.subscribe(['preference.viewport'], vi.fn());
    expect(source.get('preference.viewport')).toBe('unknown');
    off();
  });

  it('retires all channels even if a host cleanup throws, preserving the actual errors', () => {
    for (const multiple of [false, true]) {
      const mediaEvents = new Map<string, Set<() => void>>();
      const resizeEvents = new Set<() => void>();
      const mediaError = new Error('media cleanup failed');
      const resizeError = new Error('resize cleanup failed');
      let failMedia = true;
      let failResize = multiple;
      const view = {
        innerWidth: 800,
        matchMedia(query: string) {
          const listeners = new Set<() => void>();
          mediaEvents.set(query, listeners);
          return {
            matches: query.endsWith('no-preference)'),
            addEventListener: (_event: string, fn: () => void) => listeners.add(fn),
            removeEventListener(_event: string, fn: () => void) {
              listeners.delete(fn);
              if (failMedia && query.endsWith('no-preference)')) {
                failMedia = false;
                throw mediaError;
              }
            },
          };
        },
        addEventListener(_event: string, fn: () => void) {
          resizeEvents.add(fn);
        },
        removeEventListener(_event: string, fn: () => void) {
          resizeEvents.delete(fn);
          if (failResize) {
            failResize = false;
            throw resizeError;
          }
        },
      };
      const doc = { defaultView: view } as unknown as Document;
      const source = createDefaultWebPreferenceSource(undefined, doc)!;
      const keys = ['preference.reducedMotion', 'preference.viewport'] as const;
      const off = source.subscribe(keys, vi.fn());
      let observed: unknown;
      try {
        off();
      } catch (error) {
        observed = error;
      }
      if (multiple) {
        expect(observed).toBeInstanceOf(AggregateError);
        const failures = (observed as AggregateError).errors;
        expect(failures).toHaveLength(2);
        expect(failures[0]).toBe(mediaError);
        expect(failures[1]).toBe(resizeError);
      } else {
        expect(observed).toBe(mediaError);
      }
      expect([...mediaEvents.values()].map((listeners) => listeners.size)).toEqual([0, 0]);
      expect(resizeEvents.size).toBe(0);
      expect(source.get('preference.viewport')).toBe('unknown');

      const next = source.subscribe(keys, vi.fn());
      expect([...mediaEvents.values()].map((listeners) => listeners.size)).toEqual([1, 1]);
      expect(resizeEvents.size).toBe(1);
      expect(source.get('preference.viewport')).toBe('wide');
      next();
      expect(resizeEvents.size).toBe(0);
      expect([...mediaEvents.values()].map((listeners) => listeners.size)).toEqual([0, 0]);
    }
  });

  it('does not let an observer disconnect failure prevent media cleanup', () => {
    const failure = new Error('observer disconnect failed');
    const mediaEvents = new Map<string, Set<() => void>>();
    const view = {
      MutationObserver: class {
        observe() {}
        disconnect() {
          throw failure;
        }
      },
      matchMedia(query: string) {
        const listeners = new Set<() => void>();
        mediaEvents.set(query, listeners);
        return {
          matches: query.endsWith('light)'),
          addEventListener: (_event: string, fn: () => void) => listeners.add(fn),
          removeEventListener: (_event: string, fn: () => void) => listeners.delete(fn),
        };
      },
    };
    const doc = { defaultView: view, documentElement: {} } as unknown as Document;
    const source = createDefaultWebPreferenceSource(undefined, doc)!;
    const off = source.subscribe(['preference.colorScheme'], vi.fn());
    let observed: unknown;
    try {
      off();
    } catch (error) {
      observed = error;
    }
    expect(observed).toBe(failure);
    expect([...mediaEvents.values()].map((listeners) => listeners.size)).toEqual([0, 0]);
  });

  it('rolls back a partially attached viewport and any earlier acquired channels', () => {
    const mediaEvents = new Set<() => void>();
    const resizeEvents = new Set<() => void>();
    const registrationError = new Error('resize registration failed after attaching');
    const rollbackError = new Error('resize rollback failed after detaching');
    let failRegistration = true;
    let failRollback = false;
    const view = {
      innerWidth: 800,
      matchMedia(query: string) {
        return {
          matches: query.endsWith('no-preference)'),
          addEventListener: (_event: string, fn: () => void) => mediaEvents.add(fn),
          removeEventListener: (_event: string, fn: () => void) => mediaEvents.delete(fn),
        };
      },
      addEventListener(_event: string, fn: () => void) {
        resizeEvents.add(fn);
        if (failRegistration) throw registrationError;
      },
      removeEventListener(_event: string, fn: () => void) {
        resizeEvents.delete(fn);
        if (failRollback) throw rollbackError;
      },
    };
    const doc = { defaultView: view } as unknown as Document;
    const source = createDefaultWebPreferenceSource(undefined, doc)!;
    const off = source.subscribe(['preference.viewport'], vi.fn());
    expect(source.get('preference.viewport')).toBe('unknown');
    expect(resizeEvents.size).toBe(0);
    off();

    failRollback = true;
    let observed: unknown;
    try {
      source.subscribe(['preference.reducedMotion', 'preference.viewport'], vi.fn());
    } catch (error) {
      observed = error;
    }
    expect(observed).toBeInstanceOf(AggregateError);
    const failures = (observed as AggregateError).errors;
    expect(failures).toHaveLength(2);
    expect(failures[0]).toBe(registrationError);
    expect(failures[1]).toBe(rollbackError);
    expect(resizeEvents.size).toBe(0);
    expect(mediaEvents.size).toBe(0);
    expect(source.get('preference.viewport')).toBe('unknown');

    failRegistration = failRollback = false;
    const next = source.subscribe(['preference.reducedMotion', 'preference.viewport'], vi.fn());
    expect(source.get('preference.viewport')).toBe('wide');
    expect(resizeEvents.size).toBe(1);
    expect(mediaEvents.size).toBe(1);
    next();
    expect(resizeEvents.size).toBe(0);
    expect(mediaEvents.size).toBe(0);
  });

  it('reads only a mounted lease and replaces retained permission on an unknown remount', () => {
    const key = 'preference.reducedTransparency';
    const observer = new PreferenceObserver([key]);
    const source = reducedMotion('no-preference');
    const root = document.createElement('div');
    const published: string[] = [];
    const publish = (values: readonly string[]) => published.push(values[0]!);
    observer.update(source);
    expect(observer.get(key)).toBe('unknown');
    const first = new AbortController();
    observer.attach(root, first.signal, publish, source);
    expect(observer.get(key)).toBe('no-preference');
    first.abort();
    observer.update(source);
    expect(observer.get(key)).toBe('unknown');

    const second = new AbortController();
    let notify!: () => void;
    observer.attach(root, second.signal, publish, {
      get: () => 'unknown',
      subscribe(_keys, invalidate) {
        notify = invalidate;
        return () => {};
      },
    });
    notify();
    expect(published).toEqual(['no-preference', 'unknown']);
    second.abort();
  });

  it('discards a preference read that replaces its own source before returning', () => {
    const observer = new PreferenceObserver(['preference.reducedTransparency']);
    const life = new AbortController();
    const published: string[] = [];
    const replacement = reducedMotion('reduce');
    observer.attach(
      document.createElement('div'),
      life.signal,
      (values) => published.push(values[0]!),
      {
        get() {
          observer.update(replacement);
          return 'no-preference';
        },
        subscribe: () => () => {},
      }
    );
    expect(published).toEqual(['reduce']);
    life.abort();
  });

  it('moves default observations with an adopted root without rebinding explicit sources', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const life = new AbortController();
    const source = document.createElement('div');
    try {
      const target = frame.contentDocument!;
      const key = 'preference.reducedTransparency';
      document.body.append(source);
      const observer = new PreferenceObserver([key]);
      const watch = (view: Window, reduce: boolean) => {
        const native = view.matchMedia.bind(view);
        const media = new Map<string, MediaQueryList>();
        vi.spyOn(view, 'matchMedia').mockImplementation((query) => {
          const list = native(query);
          Object.defineProperty(list, 'matches', {
            value: query.endsWith(reduce ? ': reduce)' : ': no-preference)'),
          });
          vi.spyOn(list, 'removeEventListener');
          media.set(query, list);
          return list;
        });
        return media;
      };
      const previous = watch(window, false);
      const next = watch(target.defaultView!, true);
      const values: string[] = [];
      observer.attach(source, life.signal, ([value]) => values.push(value!));
      target.body.append(target.adoptNode(source));
      observer.update();
      expect(values).toEqual(['no-preference', 'reduce']);
      expect(observer.get(key)).toBe('reduce');
      expect(previous.size).toBe(2);
      for (const item of previous.values()) expect(item.removeEventListener).toHaveBeenCalledOnce();
      const custom = reducedMotion('no-preference');
      const subscribe = vi.spyOn(custom, 'subscribe');
      observer.update(custom);
      expect(next.size).toBe(2);
      for (const item of next.values()) expect(item.removeEventListener).toHaveBeenCalledOnce();
      observer.update(custom);
      expect(observer.get(key)).toBe('no-preference');
      expect(subscribe).toHaveBeenCalledOnce();
      expect(values).toEqual(['no-preference', 'reduce', 'no-preference']);
    } finally {
      source.remove();
      life.abort();
      vi.restoreAllMocks();
      frame.remove();
    }
  });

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

describe('colorSchemeObserver', () => {
  const scheme = 'preference.colorScheme';
  it('shares media and markers with mixed observers until the last release', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const doc = frame.contentDocument!,
      view = doc.defaultView!;
    const root = doc.createElement('div'),
      life = new AbortController();
    const native = view.matchMedia.bind(view),
      media: MediaQueryList[] = [];
    vi.spyOn(view, 'matchMedia').mockImplementation((query) => {
      const item = native(query);
      Object.defineProperty(item, 'matches', { value: query.endsWith(': light)') });
      vi.spyOn(item, 'removeEventListener');
      media.push(item);
      return item;
    });
    const single = colorSchemeObserver(),
      values: string[] = [];
    const mixed = createDefaultWebPreferenceSource(undefined, doc)!;
    const notify = vi.fn();
    try {
      single.attach(root, life.signal, ([value]) => values.push(value!));
      const off = mixed.subscribe(
        [scheme, scheme, 'preference.controlProfile'],
        notify,
        life.signal
      );
      expect(media).toHaveLength(4);
      doc.documentElement.dataset.theme = 'light';
      doc.documentElement.classList.add('dark');
      doc.documentElement.dataset.controlProfile = 'fine';
      await vi.waitFor(() => expect(values).toEqual(['light', 'dark']));
      expect(mixed.get(scheme)).toBe('dark');
      expect(notify).toHaveBeenCalledOnce();
      off();
      off();
      for (const item of media.slice(0, 2)) expect(item.removeEventListener).not.toHaveBeenCalled();
      doc.documentElement.classList.remove('dark');
      await vi.waitFor(() => expect(values).toEqual(['light', 'dark', 'light']));
      expect(notify).toHaveBeenCalledOnce();
      life.abort();
      for (const item of media) expect(item.removeEventListener).toHaveBeenCalledOnce();
    } finally {
      life.abort();
      vi.restoreAllMocks();
      frame.remove();
    }
  });
  it('drops queued samples and old media callbacks across release and reacquisition', async () => {
    const root = document.createElement('div'),
      observer = colorSchemeObserver();
    let dark = false;
    const invalidate: (() => void)[] = [];
    const native = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
      const list = native(query);
      Object.defineProperty(list, 'matches', { get: () => query.endsWith(': dark)') === dark });
      vi.spyOn(list, 'addEventListener').mockImplementation((_name, listener) => {
        invalidate.push(listener as () => void);
      });
      return list;
    });
    const a = new AbortController(),
      b = new AbortController(),
      values: string[] = [];
    try {
      observer.attach(root, a.signal, () => {});
      invalidate[0]!();
      a.abort();
      observer.attach(root, b.signal, ([value]) => values.push(value!));
      dark = true;
      invalidate[0]!();
      await Promise.resolve();
      expect(values).toEqual(['light']);
      invalidate[2]!();
      await Promise.resolve();
      expect(values).toEqual(['light', 'dark']);
    } finally {
      a.abort();
      b.abort();
      vi.restoreAllMocks();
    }
  });
  it('discards superseded reads, ignores late notifications and retires reentrant leases once', () => {
    const root = document.createElement('div'),
      life = new AbortController(),
      observer = colorSchemeObserver();
    const values: string[] = [],
      release = vi.fn(),
      cancel = vi.fn();
    const replacement: WebPreferenceSource = { get: () => 'dark', subscribe: vi.fn(() => release) };
    let late!: () => void;
    observer.attach(root, life.signal, ([v]) => values.push(v!), {
      get() {
        observer.update(replacement);
        return 'light';
      },
      subscribe(keys, notify) {
        expect(keys).toEqual([scheme]);
        late = notify;
        notify();
        return cancel;
      },
    });
    late();
    observer.update(replacement);
    expect(values).toEqual(['dark']);
    expect(cancel).toHaveBeenCalledOnce();
    expect(replacement.subscribe).toHaveBeenCalledOnce();
    const aborted = vi.fn();
    observer.update({
      get: () => 'light',
      subscribe() {
        life.abort();
        return aborted;
      },
    });
    expect(release).toHaveBeenCalledOnce();
    expect(aborted).toHaveBeenCalledOnce();
    expect(values).toEqual(['dark']);
  });
  it('keeps the innermost binding when a disposer replaces its successor', () => {
    const life = new AbortController(),
      observer = colorSchemeObserver(),
      values: string[] = [];
    const release = vi.fn(),
      skipped = vi.fn(() => () => {});
    observer.attach(document.createElement('div'), life.signal, ([v]) => values.push(v!), {
      get: () => 'light',
      subscribe: () => () => observer.update({ get: () => 'unknown', subscribe: () => release }),
    });
    observer.update({ get: () => 'dark', subscribe: skipped });
    life.abort();
    expect(skipped).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
    expect(values).toEqual(['light', 'unknown']);
  });
});
