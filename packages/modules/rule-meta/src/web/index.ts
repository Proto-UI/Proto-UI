export const PREFERENCE_QUERIES = {
  'preference.reducedMotion': ['prefers-reduced-motion', ['no-preference', 'reduce']],
  'preference.reducedTransparency': ['prefers-reduced-transparency', ['no-preference', 'reduce']],
  'preference.contrast': ['prefers-contrast', ['no-preference', 'less', 'more', 'custom']],
  'preference.forcedColors': ['forced-colors', ['none', 'active']],
} as const;

export const PREFERENCE_VALUES = {
  'preference.reducedMotion': PREFERENCE_QUERIES['preference.reducedMotion'][1],
  'preference.reducedTransparency': PREFERENCE_QUERIES['preference.reducedTransparency'][1],
  'preference.contrast': PREFERENCE_QUERIES['preference.contrast'][1],
  'preference.forcedColors': PREFERENCE_QUERIES['preference.forcedColors'][1],
} as const;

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

type Query = { readonly value: string; readonly media: MediaQueryList };
type Listener = { readonly keys: readonly PreferenceKey[]; readonly invalidate: () => void };
type Observed = {
  readonly entries: readonly Query[];
  value: PreferenceValue;
  onChange: () => void;
};

export function isPreferenceKey(key: string): key is PreferenceKey {
  return Object.prototype.hasOwnProperty.call(PREFERENCE_QUERIES, key);
}

export function normalizePreference<Key extends PreferenceKey>(
  key: Key,
  value: unknown
): PreferenceValue<Key> {
  if (!isPreferenceKey(key)) return 'unknown' as PreferenceValue<Key>;
  return (
    (PREFERENCE_QUERIES[key][1] as readonly unknown[]).includes(value) ? value : 'unknown'
  ) as PreferenceValue<Key>;
}

export const normalizePreferenceValue = normalizePreference;

function queries(doc: Document, key: PreferenceKey): Query[] {
  const view = doc.defaultView;
  if (typeof view?.matchMedia !== 'function') return [];
  const [feature, values] = PREFERENCE_QUERIES[key];
  try {
    return values.map((value) => ({ value, media: view.matchMedia(`(${feature}: ${value})`) }));
  } catch {
    return [];
  }
}

function sample(key: PreferenceKey, entries: readonly Query[]): PreferenceValue {
  const matches = entries.filter((e) => e.media.matches);
  return matches.length === 1 ? normalizePreference(key, matches[0]!.value) : 'unknown';
}

class DocumentPreferenceSource {
  readonly #doc: Document;
  readonly #listeners = new Set<Listener>();
  readonly #observed = new Map<PreferenceKey, Observed>();
  #generation = 0;
  #pending = false;

  constructor(doc: Document) {
    this.#doc = doc;
  }

  get(key: PreferenceKey): PreferenceValue {
    if (!isPreferenceKey(key)) return 'unknown';
    const state = this.#observed.get(key);
    return state ? sample(key, state.entries) : sample(key, queries(this.#doc, key));
  }

  subscribe(
    keys: readonly PreferenceKey[],
    invalidate: () => void,
    signal?: AbortSignal
  ): () => void {
    if (signal?.aborted) return () => {};
    const listener: Listener = { keys: [...new Set(keys)].filter(isPreferenceKey), invalidate };
    this.#listeners.add(listener);
    this.#reconcile();
    let live = true;
    const unsubscribe = () => {
      if (!live) return;
      live = false;
      signal?.removeEventListener('abort', unsubscribe);
      if (!this.#listeners.delete(listener)) return;
      if (!this.#listeners.size) {
        ++this.#generation;
        this.#pending = false;
      }
      this.#reconcile();
    };
    signal?.addEventListener('abort', unsubscribe, { once: true });
    if (signal?.aborted) unsubscribe();
    return unsubscribe;
  }

  #reconcile(): void {
    const needed = new Set([...this.#listeners].flatMap((l) => l.keys));
    for (const [key, state] of this.#observed) {
      if (needed.has(key)) continue;
      this.#observed.delete(key);
      for (const { media } of state.entries) media.removeEventListener('change', state.onChange);
    }
    for (const key of needed) {
      if (this.#observed.has(key)) continue;
      const entries = queries(this.#doc, key);
      const observable =
        entries.length > 0 &&
        entries.every(
          ({ media }) =>
            typeof media.addEventListener === 'function' &&
            typeof media.removeEventListener === 'function'
        );
      const state: Observed = {
        entries: observable ? entries : [],
        value: observable ? sample(key, entries) : 'unknown',
        onChange: () => {},
      };
      const current = this.#generation;
      state.onChange = () => {
        if (current !== this.#generation || this.#observed.get(key) !== state || this.#pending)
          return;
        this.#pending = true;
        queueMicrotask(() => {
          if (current !== this.#generation) return;
          this.#pending = false;
          const changed = new Set<PreferenceKey>();
          for (const [k, active] of this.#observed) {
            if (!active.entries.length) continue;
            const next = sample(k, active.entries);
            if (next !== active.value) {
              active.value = next;
              changed.add(k);
            }
          }
          for (const listener of [...this.#listeners]) {
            if (!this.#listeners.has(listener) || !listener.keys.some((k) => changed.has(k)))
              continue;
            try {
              listener.invalidate();
            } catch (error) {
              queueMicrotask(() => {
                throw error;
              });
            }
          }
        });
      };
      this.#observed.set(key, state);
      for (const { media } of state.entries) media.addEventListener('change', state.onChange);
    }
  }
}

const sources = new WeakMap<Document, DocumentPreferenceSource>();

export function createDefaultWebPreferenceSource(
  getter?: (key: string) => unknown,
  doc = typeof document === 'undefined' ? undefined : document
): WebPreferenceSource | undefined {
  if (!doc) return undefined;
  let source = sources.get(doc);
  if (!source) sources.set(doc, (source = new DocumentPreferenceSource(doc)));
  const own = source;
  return {
    get: (key) => {
      try {
        return normalizePreference(key, getter ? getter(key) : own.get(key));
      } catch {
        return 'unknown' as PreferenceValue<typeof key>;
      }
    },
    subscribe: own.subscribe.bind(own),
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
  #last: PreferenceValue[];
  #source?: WebPreferenceSource;
  #root?: HTMLElement;
  #signal?: AbortSignal;
  #publish?: (values: readonly PreferenceValue[]) => void;
  #unsub?: () => void;
  #generation = 0;

  constructor(keys: readonly PreferenceKey[]) {
    this.#keys = [...keys];
    this.#last = this.#keys.map(() => 'unknown');
  }

  get<Key extends PreferenceKey>(key: Key): PreferenceValue<Key> {
    const index = this.#keys.indexOf(key);
    if (index < 0) return 'unknown';
    const active = this.#activeSource();
    return active ? normalizePreference(key, active.get(key)) : (this.#last[index] ?? 'unknown');
  }

  attach(
    root: HTMLElement,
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
    if (Object.is(source, this.#source)) return;
    this.#source = source;
    if (!this.#root || !this.#signal || this.#signal.aborted) return;
    const gen = ++this.#generation;
    const unsub = this.#unsub;
    this.#unsub = undefined;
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
    this.#last = this.#keys.map(() => 'unknown');
    signal?.removeEventListener('abort', this.#onAbort);
    unsub?.();
    return gen;
  }

  #activeSource(): WebPreferenceSource | undefined {
    return this.#source ?? createDefaultWebPreferenceSource(undefined, this.#root?.ownerDocument);
  }

  #bind(): void {
    if (!this.#signal || this.#signal.aborted) return;
    const gen = ++this.#generation;
    const unsub = this.#activeSource()?.subscribe(
      this.#keys,
      () => {
        if (gen === this.#generation) this.#sync();
      },
      this.#signal
    );
    if (gen !== this.#generation || !this.#signal || this.#signal.aborted) {
      unsub?.();
      return;
    }
    this.#unsub = unsub;
    this.#sync();
  }

  #sync(): void {
    if (!this.#publish || !this.#signal || this.#signal.aborted) return;
    const active = this.#activeSource();
    const next = this.#keys.map((key) =>
      active ? normalizePreference(key, active.get(key)) : ('unknown' as const)
    );
    if (next.length === this.#last.length && next.every((v, i) => v === this.#last[i])) return;
    this.#last = next;
    this.#publish(next);
  }
}
