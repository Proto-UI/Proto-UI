import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultWebMetaGetter,
  createDefaultWebPreferenceSource,
  WEB_PREFERENCE_QUERIES,
} from '../src';
const KEY = 'preference.reducedTransparency';
const cleanups: Array<() => void> = [];
function host() {
  const values = new Map<string, boolean>();
  const media = new Map<
    string,
    {
      matches: boolean;
      callbacks: Set<() => void>;
      history: Array<() => void>;
      addEventListener: ReturnType<typeof vi.fn>;
      removeEventListener: ReturnType<typeof vi.fn>;
    }
  >();
  const view = {
    matchMedia: vi.fn((query: string) => {
      if (!media.has(query)) {
        const callbacks = new Set<() => void>();
        const history: Array<() => void> = [];
        media.set(query, {
          get matches() {
            return values.get(query) ?? false;
          },
          callbacks,
          history,
          addEventListener: vi.fn((_event, fn) => {
            callbacks.add(fn);
            history.push(fn);
          }),
          removeEventListener: vi.fn((_event, fn) => {
            callbacks.delete(fn);
          }),
        });
      }
      return media.get(query)!;
    }),
  };
  const doc = { defaultView: view } as unknown as Document;
  return {
    doc,
    view,
    media,
    set(feature: string, value: string | undefined) {
      for (const [key, entry] of media) {
        if (!key.startsWith(`(${feature}:`)) continue;
        values.set(key, key === `(${feature}: ${value})`);
        for (const fn of entry.callbacks) fn();
      }
    },
    initial(feature: string, value: string) {
      values.set(`(${feature}: ${value})`, true);
    },
    count() {
      return [...media.values()].reduce((n, entry) => n + entry.callbacks.size, 0);
    },
  };
}
function bind(
  h: ReturnType<typeof host>,
  keys: Array<keyof typeof WEB_PREFERENCE_QUERIES> = [KEY],
  listener = vi.fn()
) {
  const getter = createDefaultWebMetaGetter(h.doc);
  const source = createDefaultWebPreferenceSource(getter, h.doc)!;
  const off = source.subscribe(keys, listener);
  cleanups.push(off);
  return { getter, source, listener, off };
}
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('bounded Web preference source', () => {
  it.each(Object.entries(WEB_PREFERENCE_QUERIES))(
    'requires an explicit matching alternative for %s',
    (key, [feature, values]) => {
      if (key === 'preference.viewport') return;
      const h = host();
      const f = bind(h, [key as keyof typeof WEB_PREFERENCE_QUERIES]);
      expect(f.getter(key)).toBe('unknown');
      for (const value of values) {
        h.set(feature as string, value);
        expect(f.getter(key)).toBe(value);
      }
      h.set(feature as string, undefined);
      expect(f.getter(key)).toBe('unknown');
    }
  );
  it('derives preference.viewport from layout width and follows resize', async () => {
    const listeners = new Set<() => void>();
    const view = {
      innerWidth: 767,
      addEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === 'resize') listeners.add(fn);
      }),
      removeEventListener: vi.fn((event: string, fn: () => void) => {
        if (event === 'resize') listeners.delete(fn);
      }),
    };
    const doc = { defaultView: view } as unknown as Document;
    const getter = createDefaultWebMetaGetter(doc);
    const source = createDefaultWebPreferenceSource(getter, doc)!;
    const listener = vi.fn();
    expect(getter('preference.viewport')).toBe('unknown');
    const off = source.subscribe(['preference.viewport'], listener);
    cleanups.push(off);
    expect(getter('preference.viewport')).toBe('compact');
    const second = source.subscribe(['preference.viewport'], vi.fn());
    expect(listeners.size).toBe(1);
    const resize = [...listeners][0]!;
    view.innerWidth = 768;
    resize();
    expect(listener).not.toHaveBeenCalled();
    for (const fn of listeners) fn();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getter('preference.viewport')).toBe('wide');
    for (const width of [-1, NaN, Infinity]) {
      view.innerWidth = width;
      expect(getter('preference.viewport')).toBe('unknown');
    }
    view.innerWidth = 0;
    expect(getter('preference.viewport')).toBe('compact');
    resize();
    off();
    expect(listeners.size).toBe(1);
    second();
    expect(listeners.size).toBe(0);
    expect(getter('preference.viewport')).toBe('unknown');
    const release = source.subscribe(['preference.viewport'], listener);
    view.innerWidth = 800;
    resize();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    release();
  });

  it('fails closed when resize observation cannot be acquired', () => {
    const doc = { defaultView: { innerWidth: 1024 } } as unknown as Document;
    const getter = createDefaultWebMetaGetter(doc);
    const source = createDefaultWebPreferenceSource(getter, doc)!;
    const off = source.subscribe(['preference.viewport'], vi.fn());
    expect(getter('preference.viewport')).toBe('unknown');
    off();
  });

  it('rolls back a resize listener when the host throws after attachment, and reconnects once', async () => {
    const active = new Set<() => void>();
    const history: Array<() => void> = [];
    let fail = true;
    const view = {
      innerWidth: 767,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event !== 'resize') return;
        active.add(cb);
        history.push(cb);
        if (fail) throw new Error('resize attached before throwing');
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') active.delete(cb);
      }),
    };
    const doc = { defaultView: view } as unknown as Document;
    const getter = createDefaultWebMetaGetter(doc);
    const source = createDefaultWebPreferenceSource(getter, doc)!;
    const first = vi.fn(),
      second = vi.fn();
    const off = source.subscribe(['preference.viewport'], first);
    const other = source.subscribe(['preference.viewport'], second);
    cleanups.push(off, other);
    expect(active.size).toBe(0);
    expect(history).toHaveLength(1);
    expect(getter('preference.viewport')).toBe('unknown');
    off();
    other();

    fail = false;
    const next = vi.fn();
    const fresh = source.subscribe(['preference.viewport'], next);
    cleanups.push(fresh);
    expect(active.size).toBe(1);
    expect(getter('preference.viewport')).toBe('compact');
    view.innerWidth = 800;
    history[0]!();
    await Promise.resolve();
    expect(next).not.toHaveBeenCalled();
    active.forEach((cb) => cb());
    await Promise.resolve();
    expect(next).toHaveBeenCalledTimes(1);
    expect(getter('preference.viewport')).toBe('wide');
    fresh();
    expect(active.size).toBe(0);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  it('rolls back a partially observed marker without disturbing media or later leases', async () => {
    const h = host();
    h.initial('pointer', 'fine');
    h.initial('prefers-reduced-transparency', 'no-preference');
    const dataset: Record<string, string> = {};
    const observers = new Set<FakeObserver>();
    const history: FakeObserver[] = [];
    let fail = true;
    class FakeObserver {
      constructor(readonly callback: () => void) {}
      observe() {
        observers.add(this);
        history.push(this);
        if (fail) throw new Error('marker observed before throwing');
      }
      disconnect() {
        observers.delete(this);
      }
    }
    const doc = {
      defaultView: { ...h.view, MutationObserver: FakeObserver },
      documentElement: { dataset },
    } as unknown as Document;
    const getter = createDefaultWebMetaGetter(doc);
    const source = createDefaultWebPreferenceSource(getter, doc)!;
    const listener = vi.fn();
    const off = source.subscribe(['preference.controlProfile', KEY], listener);
    cleanups.push(off);
    expect(observers.size).toBe(0);
    expect(history).toHaveLength(1);
    expect(h.count()).toBe(4);
    expect(getter('preference.controlProfile')).toBe('fine');
    dataset.controlProfile = 'coarse';
    history[0]!.callback();
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
    h.set('prefers-reduced-transparency', 'reduce');
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getter(KEY)).toBe('reduce');
    off();
    expect(h.count()).toBe(0);

    fail = false;
    const fresh = vi.fn();
    const release = source.subscribe(['preference.controlProfile', KEY], fresh);
    cleanups.push(release);
    expect(observers.size).toBe(1);
    expect(h.count()).toBe(4);
    delete dataset.controlProfile;
    history[0]!.callback();
    await Promise.resolve();
    expect(fresh).not.toHaveBeenCalled();
    observers.forEach((obs) => obs.callback());
    await Promise.resolve();
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(getter('preference.controlProfile')).toBe('fine');
    release();
    expect(observers.size).toBe(0);
    expect(h.count()).toBe(0);
  });

  it('continues retiring independent leased resources when one platform removal throws', () => {
    const h = host();
    const active = new Set<() => void>();
    const doc = {
      defaultView: {
        ...h.view,
        innerWidth: 800,
        addEventListener: (_event: string, cb: () => void) => active.add(cb),
        removeEventListener: (_event: string, cb: () => void) => {
          active.delete(cb);
          throw new Error('platform removed resize then threw');
        },
      },
    } as unknown as Document;
    const source = createDefaultWebPreferenceSource(createDefaultWebMetaGetter(doc), doc)!;
    const off = source.subscribe(['preference.viewport', KEY], vi.fn());
    cleanups.push(off);
    expect(active.size).toBe(1);
    expect(h.count()).toBe(2);
    off();
    expect(active.size).toBe(0);
    expect(h.count()).toBe(0);
    expect(createDefaultWebMetaGetter(doc)('preference.viewport')).toBe('unknown');
  });

  it('is lazy, shares per-query resources and isolates disposer identities', () => {
    const h = host();
    const getter = createDefaultWebMetaGetter(h.doc);
    const source = createDefaultWebPreferenceSource(getter, h.doc)!;
    expect(source.getter).toBe(getter);
    expect(h.view.matchMedia).not.toHaveBeenCalled();
    const listener = vi.fn();
    const first = bind(h, [KEY], listener);
    const second = bind(h, [KEY], listener);
    expect(h.count()).toBe(2);
    expect(listener).not.toHaveBeenCalled();
    expect([...h.media.values()].every((m) => m.addEventListener.mock.calls.length === 1)).toBe(
      true
    );
    first.off();
    first.off();
    expect(h.count()).toBe(2);
    second.off();
    expect(h.count()).toBe(0);
  });
  it('extends shared query demand without rescanning existing subscriptions', async () => {
    const h = host();
    const notified: string[] = [];
    const first = bind(
      h,
      [KEY],
      vi.fn(() => notified.push('first'))
    );
    const scan = vi.spyOn(Array.prototype, 'flatMap');
    let scans: number;
    try {
      const off = first.source.subscribe([KEY], () => notified.push('second'));
      cleanups.push(off);
      scans = scan.mock.calls.length;
    } finally {
      scan.mockRestore();
    }
    expect(scans).toBe(0);
    expect(h.count()).toBe(2);
    h.set('prefers-reduced-transparency', 'reduce');
    await Promise.resolve();
    expect(notified).toEqual(['first', 'second']);
  });
  it('notifies only changed consumed keys and coalesces final effective snapshots', async () => {
    const h = host();
    h.initial('prefers-reduced-transparency', 'no-preference');
    const a = bind(h);
    const b = bind(h, ['preference.contrast']);
    h.set('prefers-reduced-transparency', 'reduce');
    h.set('prefers-reduced-transparency', 'no-preference');
    await Promise.resolve();
    expect(a.listener).not.toHaveBeenCalled();
    h.set('prefers-reduced-transparency', 'reduce');
    h.set('prefers-reduced-transparency', 'reduce');
    await Promise.resolve();
    expect(a.listener).toHaveBeenCalledTimes(1);
    expect(b.listener).not.toHaveBeenCalled();
    h.set('prefers-contrast', 'more');
    await Promise.resolve();
    expect(b.listener).toHaveBeenCalledTimes(1);
  });
  it('does not cross Document realms and ignores old generation callbacks after reconnect', async () => {
    const h = host();
    const other = host();
    const a = bind(h);
    const b = bind(other);
    const old = [...h.media.values()][0].history[0];
    h.set('prefers-reduced-transparency', 'reduce');
    a.off();
    const c = bind(h);
    old();
    await Promise.resolve();
    expect(a.listener).not.toHaveBeenCalled();
    expect(b.listener).not.toHaveBeenCalled();
    expect(c.listener).not.toHaveBeenCalled();
    h.set('prefers-reduced-transparency', 'no-preference');
    await Promise.resolve();
    expect(c.listener).toHaveBeenCalledTimes(1);
    expect(b.getter(KEY)).toBe('unknown');
  });
  it('does not deliver to released listeners and does not starve peers after a listener throws', () => {
    const jobs: Array<() => void> = [];
    vi.stubGlobal('queueMicrotask', (fn: () => void) => jobs.push(fn));
    const h = host();
    const error = new Error('consumer error');
    const a = bind(
      h,
      [KEY],
      vi.fn(() => {
        throw error;
      })
    );
    const b = bind(h);
    h.set('prefers-reduced-transparency', 'reduce');
    jobs.shift()!();
    expect(a.listener).toHaveBeenCalledTimes(1);
    expect(b.listener).toHaveBeenCalledTimes(1);
    expect(jobs.shift()).toThrow(error);
    h.set('prefers-reduced-transparency', 'no-preference');
    a.off();
    b.off();
    jobs.shift()!();
    expect(b.listener).toHaveBeenCalledTimes(1);
  });
  it('uses unknown without APIs or usable event listeners', () => {
    const missing = { defaultView: null } as Document;
    const getter = createDefaultWebMetaGetter(missing);
    const source = createDefaultWebPreferenceSource(getter, missing)!;
    const off = source.subscribe([KEY], vi.fn());
    cleanups.push(off);
    expect(getter(KEY)).toBe('unknown');
    const h = host();
    h.initial('prefers-reduced-transparency', 'no-preference');
    h.view.matchMedia('(prefers-reduced-transparency: no-preference)').addEventListener =
      undefined as any;
    const f = bind(h);
    expect(f.getter(KEY)).toBe('unknown');
    expect(h.count()).toBe(0);
  });
  it('invalidates preference.colorScheme on post-mount .dark/.light class and data-theme toggles and cleans up observer', async () => {
    const h = host();
    h.initial('prefers-color-scheme', 'light');
    const classes = new Set<string>();
    const dataset: Record<string, string | undefined> = {};
    const observers: Array<{
      cb: () => void;
      target: unknown;
      options: unknown;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];
    class FakeMutationObserver {
      cb: () => void;
      target: unknown;
      options: unknown;
      disconnect = vi.fn();
      constructor(cb: () => void) {
        this.cb = cb;
      }
      observe(target: unknown, options: unknown) {
        this.target = target;
        this.options = options;
        observers.push(this);
      }
    }
    const documentElement = {
      dataset,
      classList: {
        contains: (name: string) => classes.has(name),
      },
    };
    const doc = {
      defaultView: {
        ...h.view,
        MutationObserver: FakeMutationObserver,
      },
      documentElement,
    } as unknown as Document;

    const getter = createDefaultWebMetaGetter(doc);
    const source = createDefaultWebPreferenceSource(getter, doc)!;
    const listener = vi.fn();
    const off = source.subscribe(['preference.colorScheme'], listener);
    cleanups.push(off);

    expect(getter('preference.colorScheme')).toBe('light');
    expect(observers).toHaveLength(1);
    expect(observers[0]!.target).toBe(documentElement);
    expect(observers[0]!.options).toEqual({
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    // Unrelated class mutation does not invalidate when resolved colorScheme is unchanged.
    classes.add('unrelated');
    observers[0]!.cb();
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();

    // Toggling .dark class after mount invalidates and resolves to 'dark'.
    classes.add('dark');
    observers[0]!.cb();
    await Promise.resolve();
    expect(getter('preference.colorScheme')).toBe('dark');
    expect(listener).toHaveBeenCalledTimes(1);

    // Media query change while explicit .dark marker wins does not spuriously invalidate.
    h.set('prefers-color-scheme', 'dark');
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);

    // Switching via data-theme="light" after removing .dark invalidates to 'light'.
    classes.delete('dark');
    dataset.theme = 'light';
    observers[0]!.cb();
    await Promise.resolve();
    expect(getter('preference.colorScheme')).toBe('light');
    expect(listener).toHaveBeenCalledTimes(2);

    // Removing explicit markers falls back to current media query ('dark') and invalidates.
    delete dataset.theme;
    observers[0]!.cb();
    await Promise.resolve();
    expect(getter('preference.colorScheme')).toBe('dark');
    expect(listener).toHaveBeenCalledTimes(3);

    // Unsubscribing disconnects the MutationObserver and ignores stale callbacks.
    off();
    expect(observers[0]!.disconnect).toHaveBeenCalledTimes(1);
    classes.add('light');
    observers[0]!.cb();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('lets the document force the control profile and follows the pointer without a marker', () => {
    const h = host();
    const dataset: Record<string, string> = {};
    Object.assign(h.doc, { documentElement: { dataset } });
    h.initial('pointer', 'fine');
    const read = () => createDefaultWebMetaGetter(h.doc)('preference.controlProfile');
    expect(read()).toBe('fine');
    dataset.controlProfile = 'coarse';
    expect(read()).toBe('coarse');
    dataset.controlProfile = 'phone';
    expect(read()).toBe('fine');
  });
});
