const scheme = 'preference.colorScheme';
const UNKNOWN = 'unknown';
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
type Observation = { read: Read; live: boolean; close: () => void };
type Channel = Observation & {
  release: () => void;
  refs: number;
  value: PreferenceValue;
  changed?: boolean;
};

// Retire every owned host subscription before reporting a real cleanup failure.
// A single error remains the same object rather than becoming an aggregate.
function closeAll<T>(items: readonly T[], close: (item: T) => void): void {
  const failures: unknown[] = [];
  for (const item of items)
    try {
      close(item);
    } catch (error) {
      failures.push(error);
    }
  if (failures.length) throw failures.length === 1 ? failures[0] : new AggregateError(failures);
}

// 只有回滚成功才能降级到 unknown。媒体清理失败时，标记观察器也必须一并释放。
function rollback(error: unknown, release: () => void, abandon?: () => void): void {
  try {
    release();
  } catch (cleanup) {
    const failure = new AggregateError([error, cleanup]);
    if (abandon) rollback(failure, abandon);
    throw failure;
  }
}

function readScheme(doc: Document): PreferenceValue | undefined {
  const root = doc.documentElement;
  const theme = root?.dataset?.theme;
  return (['dark', 'light'] as const).find(
    (value) => theme === value || root?.classList?.contains(value)
  );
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
  const disconnect = () => observer?.disconnect();
  const remove = () => {
    if (changed) closeAll(media, (entry) => entry.removeEventListener('change', changed));
  };
  if (changed && markers && doc.documentElement) {
    try {
      observer = new (view?.MutationObserver ?? globalThis.MutationObserver)(changed);
      observer.observe(doc.documentElement, { attributes: true, attributeFilter: markers });
    } catch (error) {
      rollback(error, disconnect);
      observer = undefined;
    }
  }
  if (view) {
    try {
      const queries = values.map((value) => view.matchMedia(`(${feature}: ${value})`));
      if (
        queries.every(
          (m) =>
            typeof m.addEventListener === 'function' && typeof m.removeEventListener === 'function'
        )
      ) {
        media = queries;
        if (changed) {
          for (const m of media) m.addEventListener('change', changed);
        }
      }
    } catch (error) {
      rollback(error, remove, disconnect);
      media = [];
    }
  }
  return {
    live: !!(observer || media.length),
    read: (): PreferenceValue => {
      let value: PreferenceValue | undefined;
      try {
        const marker = override?.(doc);
        if (marker) return marker;
        for (const [i, { matches }] of media.entries()) {
          if (matches === false) continue;
          if (matches !== true || value) return UNKNOWN;
          value = values[i]!;
        }
      } catch {
        return UNKNOWN;
      }
      return value ?? UNKNOWN;
    },
    close: () => closeAll([disconnect, remove], (release) => release()),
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
function createChannels(doc: Document) {
  const active = new Map<PreferenceKey, Channel>(),
    listeners = new Set<() => void>();
  let pending: Channel | undefined;
  function acquire(key: PreferenceKey, open: (doc: Document, changed: () => void) => Observation) {
    let entry = active.get(key);
    if (!entry) {
      const channel = open(doc, () => {
        // 注册完成前和最后一次释放后，宿主回调都不能排入新批次。
        if (pending || !entry?.refs) return;
        pending = entry;
        queueMicrotask(() => {
          if (pending !== entry) return;
          pending = undefined;

          // 先采样全部通道，再按注册顺序通知仍然有效的订阅。
          for (const item of active.values()) {
            if (!item.live) continue;
            const next = item.read();
            item.changed = item.value !== next;
            item.value = next;
          }
          for (const listener of [...listeners])
            if (listeners.has(listener))
              try {
                listener();
              } catch (error) {
                queueMicrotask(() => {
                  throw error;
                });
              }
        });
      });
      entry = {
        ...channel,
        refs: 0,
        value: channel.read(),
        release() {
          if (!--entry!.refs) {
            active.delete(key);
            channel.close();
          }
        },
      };
      active.set(key, entry);
    }
    entry.refs++;
    return entry;
  }
  function listen(listener: () => void, dispose: () => void) {
    listeners.add(listener);
    return () => {
      if (!listeners.delete(listener)) return;
      if (!listeners.size) pending = undefined;
      dispose();
    };
  }
  return { active, acquire, listen };
}
function channelsFor(doc: Document) {
  let source = sources.get(doc);
  if (!source) sources.set(doc, (source = createChannels(doc)));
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
      const release = () => closeAll(channels, (item) => item.release());
      try {
        for (const key of unique) {
          channels.push(
            source.acquire(key, (owner, changed) => openPreference(key, owner, changed))
          );
        }
      } catch (error) {
        rollback(error, release);
        throw error;
      }
      const off = source.listen(() => {
        if (channels.some((item) => item.changed)) notify();
      }, release);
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
        const stale = () => id !== generation || signal.aborted;
        retire();
        if (stale()) return;
        // 显式来源和文档通道互斥，只有文档通道需要共享监听器。
        const src = next ? undefined : channelsFor(key as Document);
        const entry = src?.acquire(scheme, openScheme);
        const sync = () => {
          if (!off || stale()) return;
          const raw = entry ? entry.read() : next!.get(scheme);
          const value = (schemeQuery[1] as readonly string[]).includes(raw) ? raw : UNKNOWN;
          if (!stale() && value !== last) publish([(last = value)]);
        };
        const unsubscribe = entry
          ? src!.listen(() => {
              if (entry.changed) sync();
            }, entry.release)
          : next!.subscribe([scheme], sync, signal);
        if (stale()) unsubscribe?.();
        else {
          off = unsubscribe;
          sync();
        }
      }
      reset = close;
      refresh = bind;
      signal.addEventListener('abort', close, { once: true });
      bind(source);
    },
  };
}
