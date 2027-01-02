const scheme = 'preference.colorScheme';
const schemeQuery = ['prefers-color-scheme', ['light', 'dark']] as const;
export const PREFERENCE_QUERIES = {
  'preference.reducedMotion': ['prefers-reduced-motion', ['no-preference', 'reduce']],
  'preference.reducedTransparency': ['prefers-reduced-transparency', ['no-preference', 'reduce']],
  'preference.contrast': ['prefers-contrast', ['no-preference', 'less', 'more', 'custom']],
  'preference.forcedColors': ['forced-colors', ['none', 'active']],
  'preference.colorScheme': schemeQuery,
  // No media query. The document answers once, for its lifetime.
  'styleSupport.backdropBlur4px': [undefined, ['supported', 'unsupported']],
  'preference.controlProfile': ['pointer', ['coarse', 'fine']],
  // Derived from the document's layout viewport width rather than a media feature.
  'preference.viewport': [undefined, ['compact', 'wide']],
} as const;

export const PREFERENCE_VALUES = /* @__PURE__ */ (() =>
  Object.fromEntries(
    Object.entries(PREFERENCE_QUERIES).map(([key, [, values]]) => [key, values])
  ) as {
    readonly [Key in PreferenceKey]: (typeof PREFERENCE_QUERIES)[Key][1];
  })();

export type PreferenceKey = keyof typeof PREFERENCE_QUERIES;
export type PreferenceValue<Key extends PreferenceKey = PreferenceKey> =
  | (typeof PREFERENCE_QUERIES)[Key][1][number]
  | 'unknown';
export type PreferenceSnapshot = { readonly [Key in PreferenceKey]: PreferenceValue<Key> };

export interface WebPreferenceSource {
  get<Key extends PreferenceKey>(key: Key): PreferenceValue<Key>;
  subscribe(
    keys: readonly PreferenceKey[],
    invalidate: () => void,
    signal?: AbortSignal
  ): () => void;
}

export function isPreferenceKey(key: string): key is PreferenceKey {
  return Object.hasOwn(PREFERENCE_QUERIES, key);
}

export function normalizePreference<Key extends PreferenceKey>(
  key: Key,
  value: unknown
): PreferenceValue<Key> {
  if (!isPreferenceKey(key)) return 'unknown' as PreferenceValue<Key>;
  if (key === 'styleSupport.backdropBlur4px' && typeof value === 'boolean')
    return (value ? 'supported' : 'unsupported') as PreferenceValue<Key>;
  return (
    (PREFERENCE_QUERIES[key][1] as readonly unknown[]).includes(value) ? value : 'unknown'
  ) as PreferenceValue<Key>;
}

export const normalizePreferenceValue = normalizePreference;

/** Whether the browser of this document blurs a backdrop; `unknown` when it cannot say. */
export function supportsBackdropBlur(doc: Document | undefined): boolean | 'unknown' {
  try {
    return doc?.defaultView?.CSS?.supports('backdrop-filter', 'blur(4px)') ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

type QuerySpec = (typeof PREFERENCE_QUERIES)[PreferenceKey];
type Read = () => PreferenceValue;
type Channel = {
  read: Read;
  close: () => void;
  live: boolean;
  refs: number;
  value: PreferenceValue;
};
type Listener = { channels: Channel[]; notify: () => void };

// Retire every owned host subscription before reporting a real cleanup failure.
// A single error remains the same object rather than becoming an aggregate.
function closeAll(releases: readonly (() => void)[]): void {
  const failures: unknown[] = [];
  for (const release of releases)
    try {
      release();
    } catch (error) {
      failures.push(error);
    }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'Preference observation cleanup');
}

// Failed capability probes may fall back to unknown only when rollback succeeded.
function rollback(error: unknown, release: () => void): void {
  try {
    release();
  } catch (cleanup) {
    throw new AggregateError([error, cleanup], 'Preference observation rollback');
  }
}

function readScheme(doc: Document): PreferenceValue | undefined {
  const root = doc.documentElement;
  const theme = root?.dataset?.theme;
  if (theme === 'dark' || root?.classList?.contains('dark')) return 'dark';
  if (theme === 'light' || root?.classList?.contains('light')) return 'light';
}

function readProfile(doc: Document): PreferenceValue | undefined {
  const profile = doc.documentElement?.dataset?.controlProfile;
  return profile === 'coarse' || profile === 'fine' ? profile : undefined;
}

function mediaChannel(
  doc: Document,
  [feature, values]: QuerySpec,
  changed?: () => void,
  markers?: string[],
  override?: (doc: Document) => PreferenceValue | undefined
) {
  const view = doc.defaultView;
  let observer: MutationObserver | undefined;
  let media: MediaQueryList[] = [];
  const remove = () => {
    if (changed) closeAll(media.map((entry) => () => entry.removeEventListener('change', changed)));
  };
  if (feature && typeof view?.matchMedia === 'function') {
    try {
      media = values.map((value) => view.matchMedia(`(${feature}: ${value})`));
      if (
        !media.every(
          (m) =>
            typeof m.addEventListener === 'function' && typeof m.removeEventListener === 'function'
        )
      )
        media = [];
    } catch {
      media = [];
    }
  }
  if (changed && markers && doc.documentElement) {
    try {
      observer = new (view?.MutationObserver ?? globalThis.MutationObserver)(changed);
      observer.observe(doc.documentElement, { attributes: true, attributeFilter: markers });
    } catch (error) {
      rollback(error, () => observer?.disconnect());
      observer = undefined;
    }
  }
  if (changed)
    try {
      for (const m of media) m.addEventListener('change', changed);
    } catch (error) {
      try {
        rollback(error, remove);
      } catch (failure) {
        rollback(failure, () => observer?.disconnect());
        throw failure;
      }
      media = [];
    }
  return {
    live: !!(observer || media.length),
    read: (): PreferenceValue => {
      let value: PreferenceValue = 'unknown';
      try {
        const marker = override?.(doc);
        if (marker) return marker;
        for (const [i, m] of media.entries()) {
          const match = m.matches;
          if (match === false) continue;
          if (match !== true || value !== 'unknown') return 'unknown';
          value = values[i]!;
        }
      } catch {
        return 'unknown';
      }
      return value;
    },
    close: () => closeAll([() => observer?.disconnect(), remove]),
  };
}

const openScheme = (doc: Document, changed?: () => void) =>
  mediaChannel(doc, schemeQuery, changed, ['class', 'data-theme'], readScheme);
function viewportChannel(doc: Document, changed?: () => void) {
  const view = doc.defaultView;
  if (
    changed &&
    typeof view?.addEventListener === 'function' &&
    typeof view.removeEventListener === 'function'
  ) {
    try {
      view.addEventListener('resize', changed);
      return {
        live: true,
        read(): PreferenceValue {
          try {
            const width = view.innerWidth;
            if (Number.isFinite(width) && width >= 0) return width >= 768 ? 'wide' : 'compact';
          } catch {
            return 'unknown';
          }
          return 'unknown';
        },
        close() {
          view.removeEventListener('resize', changed);
        },
      };
    } catch (error) {
      rollback(error, () => view.removeEventListener('resize', changed));
    }
  }
  return { live: false, read: () => 'unknown' as const, close: () => {} };
}

function openPreference(key: PreferenceKey, doc: Document, changed?: () => void) {
  if (key === scheme) return openScheme(doc, changed);
  if (key === 'preference.viewport') return viewportChannel(doc, changed);
  if (key === 'styleSupport.backdropBlur4px')
    return {
      live: false,
      read: () => normalizePreference(key, supportsBackdropBlur(doc)),
      close: () => {},
    };
  return key === 'preference.controlProfile'
    ? mediaChannel(doc, PREFERENCE_QUERIES[key], changed, ['data-control-profile'], readProfile)
    : mediaChannel(doc, PREFERENCE_QUERIES[key], changed);
}

// 同一 Document 的单项和组合订阅共用媒体监听器，按注册顺序每批只通知一次。
const sources = new WeakMap<Document, ReturnType<typeof createChannels>>();
function createChannels() {
  const active = new Map<PreferenceKey, Channel>(),
    listeners = new Set<Listener>();
  let pending: Channel | undefined;
  function acquire(
    key: PreferenceKey,
    open: (changed: () => void) => Pick<Channel, 'read' | 'close' | 'live'>
  ) {
    let entry = active.get(key);
    if (!entry) {
      const channel = open(() => {
        if (pending || !entry || active.get(key) !== entry) return;
        pending = entry;
        queueMicrotask(() => {
          if (pending !== entry) return;
          pending = undefined;
          const changed = new Set<Channel>();
          for (const item of active.values()) {
            if (!item.live) continue;
            const next = item.read();
            if (item.value !== next) {
              item.value = next;
              changed.add(item);
            }
          }
          for (const listener of [...listeners])
            if (listeners.has(listener) && listener.channels.some((item) => changed.has(item)))
              try {
                listener.notify();
              } catch (error) {
                queueMicrotask(() => {
                  throw error;
                });
              }
        });
      });
      entry = { ...channel, refs: 0, value: channel.read() };
      active.set(key, entry);
    }
    entry.refs++;
    return entry;
  }
  function release(keys: readonly PreferenceKey[], channels: Channel[]) {
    closeAll(
      channels.map((item, i) => () => {
        if (!--item.refs) {
          active.delete(keys[i]!);
          item.close();
        }
      })
    );
  }
  function listen(keys: readonly PreferenceKey[], channels: Channel[], notify: () => void) {
    const listener = { channels, notify };
    listeners.add(listener);
    return () => {
      if (!listeners.delete(listener)) return;
      if (!listeners.size) pending = undefined;
      release(keys, channels);
    };
  }
  return { active, acquire, listen, release };
}
function channelsFor(doc: Document) {
  let source = sources.get(doc);
  if (!source) sources.set(doc, (source = createChannels()));
  return source;
}

export function createDefaultWebPreferenceSource(
  getter?: (key: string) => unknown,
  doc: Document | undefined = globalThis.document
): WebPreferenceSource | undefined {
  if (!doc) return undefined;
  const source = channelsFor(doc);
  return {
    get: (key) => {
      try {
        return normalizePreference(
          key,
          getter
            ? getter(key)
            : isPreferenceKey(key)
              ? (source.active.get(key) ?? openPreference(key, doc)).read()
              : undefined
        );
      } catch {
        return 'unknown' as PreferenceValue<typeof key>;
      }
    },
    subscribe(keys, notify, signal) {
      if (signal?.aborted) return () => {};
      const unique = [...new Set(keys)].filter(isPreferenceKey);
      const channels: Channel[] = [];
      try {
        for (const key of unique) {
          channels.push(source.acquire(key, (changed) => openPreference(key, doc, changed)));
        }
      } catch (error) {
        rollback(error, () => source.release(unique, channels));
        throw error;
      }
      const off = source.listen(unique, channels, notify);
      const unsubscribe = () => {
        signal?.removeEventListener('abort', unsubscribe);
        off();
      };
      signal?.addEventListener('abort', unsubscribe, { once: true });
      if (signal?.aborted) unsubscribe();
      return unsubscribe;
    },
  };
}

export function preferenceSnapshot(
  source: WebPreferenceSource | undefined,
  keys: readonly PreferenceKey[]
): PreferenceSnapshot {
  const values = {} as PreferenceSnapshot;
  for (const key of Object.keys(PREFERENCE_QUERIES) as PreferenceKey[]) {
    Object.defineProperty(values, key, {
      value: keys.includes(key) && source ? normalizePreference(key, source.get(key)) : 'unknown',
      enumerable: true,
    });
  }
  return Object.freeze(values);
}

export class PreferenceObserver {
  readonly #keys: readonly PreferenceKey[];
  #last?: PreferenceValue[];
  #source?: WebPreferenceSource;
  #bound?: WebPreferenceSource;
  #document?: Document;
  #root?: HTMLElement | null;
  #signal?: AbortSignal;
  #publish?: (values: readonly PreferenceValue[]) => void;
  #unsub?: () => void;
  #generation = 0;

  constructor(keys: readonly PreferenceKey[]) {
    this.#keys = [...keys];
  }

  get<Key extends PreferenceKey>(key: Key): PreferenceValue<Key> {
    if (!this.#bound || !this.#keys.includes(key)) return 'unknown';
    const gen = this.#generation;
    const value = this.#bound.get(key);
    return gen === this.#generation ? normalizePreference(key, value) : 'unknown';
  }

  attach(
    root: HTMLElement | null,
    signal: AbortSignal,
    publish: (values: readonly PreferenceValue[]) => void,
    source?: WebPreferenceSource
  ): void {
    const gen = this.#teardown();
    if (gen !== this.#generation || signal.aborted) return;
    this.#root = root;
    this.#signal = signal;
    this.#publish = publish;
    this.#source = source;
    signal.addEventListener('abort', this.#onAbort, { once: true });
    this.#bind();
  }

  update(source?: WebPreferenceSource): void {
    if (this.#root === undefined || !this.#signal || this.#signal.aborted) return;
    if (
      source === this.#source &&
      (source || this.#document === (this.#root?.ownerDocument ?? globalThis.document))
    )
      return;
    this.#source = source;
    const gen = ++this.#generation;
    const unsub = this.#unsub;
    this.#unsub = this.#bound = undefined;
    unsub?.();
    if (gen !== this.#generation) return;
    this.#bind();
  }

  readonly #onAbort = () => this.#teardown();

  #teardown(): number {
    const gen = ++this.#generation;
    const signal = this.#signal;
    const unsub = this.#unsub;
    this.#unsub = this.#root = this.#signal = this.#publish = this.#source = undefined;
    this.#bound = this.#last = this.#document = undefined;
    signal?.removeEventListener('abort', this.#onAbort);
    unsub?.();
    return gen;
  }

  #bind(): void {
    if (this.#root === undefined || !this.#signal || this.#signal.aborted) return;
    const gen = ++this.#generation;
    this.#document = this.#source ? undefined : (this.#root?.ownerDocument ?? globalThis.document);
    const source = this.#source ?? createDefaultWebPreferenceSource(undefined, this.#document);
    const unsub = source?.subscribe(
      this.#keys,
      () => {
        if (gen === this.#generation && this.#unsub) this.#sync();
      },
      this.#signal
    );
    if (gen !== this.#generation || !this.#signal || this.#signal.aborted) {
      unsub?.();
      return;
    }
    this.#unsub = unsub;
    this.#bound = unsub ? source : undefined;
    this.#sync();
  }

  #sync(): void {
    if (!this.#publish || !this.#signal || this.#signal.aborted) return;
    const gen = this.#generation;
    const next = this.#keys.map((key) => this.get(key));
    if (gen !== this.#generation) return;
    // Even an all-unknown first snapshot must replace a retained owner's prior values.
    const last = this.#last;
    if (last && next.every((v, i) => v === last[i])) return;
    this.#last = next;
    this.#publish(next);
  }
}

// 只有一种媒体偏好时不需要构造全量快照或运行多键检查。
export function colorSchemeObserver() {
  type Source = WebPreferenceSource | undefined;
  let reset: (() => void) | undefined, refresh: ((source: Source) => void) | undefined;
  let generation = 0;
  return {
    update(source?: Source) {
      refresh?.(source);
    },
    attach(
      root: HTMLElement | null,
      signal: AbortSignal,
      publish: (values: readonly PreferenceValue[]) => void,
      source?: Source
    ) {
      const ticket = ++generation;
      reset?.();
      if (ticket !== generation || signal.aborted) return;
      let last: PreferenceValue | undefined,
        current: Source | Document,
        off: (() => void) | undefined;
      function retire() {
        const release = off;
        off = undefined;
        release?.();
      }
      function close() {
        signal.removeEventListener('abort', close);
        refresh = reset = undefined;
        retire();
      }
      function bind(next?: Source) {
        const key = next ?? root?.ownerDocument ?? globalThis.document;
        if (current === key) return;
        current = key;
        const id = ++generation;
        retire();
        if (id !== generation || signal.aborted) return;
        let get: Read;
        const sync = () => {
          if (!off || id !== generation) return;
          const value = get();
          if (id === generation && !signal.aborted && value !== last) publish([(last = value)]);
        };
        let unsubscribe: () => void;
        if (next) {
          get = () => {
            const value = next.get(scheme);
            return value === 'light' || value === 'dark' ? value : 'unknown';
          };
          unsubscribe = next.subscribe([scheme], sync, signal);
        } else {
          const owner = key as Document;
          const src = channelsFor(owner),
            entry = src.acquire(scheme, (changed) => openScheme(owner, changed));
          get = entry.read;
          unsubscribe = src.listen([scheme], [entry], sync);
        }
        if (signal.aborted || id !== generation) {
          unsubscribe?.();
          return;
        }
        off = unsubscribe;
        sync();
      }
      reset = close;
      refresh = bind;
      signal.addEventListener('abort', close, { once: true });
      bind(source);
    },
  };
}
