export const PREFERENCE_QUERIES = {
  'preference.reducedMotion': ['prefers-reduced-motion', ['no-preference', 'reduce']],
  'preference.reducedTransparency': ['prefers-reduced-transparency', ['no-preference', 'reduce']],
  'preference.contrast': ['prefers-contrast', ['no-preference', 'less', 'more', 'custom']],
  'preference.forcedColors': ['forced-colors', ['none', 'active']],
} as const;

export type PreferenceKey = keyof typeof PREFERENCE_QUERIES;
export type PreferenceValue<Key extends PreferenceKey = PreferenceKey> =
  | (typeof PREFERENCE_QUERIES)[Key][1][number]
  | 'unknown';
export type PreferenceSnapshot = {
  readonly [Key in PreferenceKey]: PreferenceValue<Key>;
};

export interface WebPreferenceSource {
  get<Key extends PreferenceKey>(key: Key): PreferenceValue<Key>;
  subscribe(
    keys: readonly PreferenceKey[],
    invalidate: () => void,
    signal?: AbortSignal
  ): () => void;
}

interface Query {
  readonly value: string;
  readonly media: MediaQueryList;
}

interface Listener {
  readonly keys: readonly PreferenceKey[];
  readonly invalidate: () => void;
}

interface Observed {
  readonly entries: readonly Query[];
  value: PreferenceValue;
  onChange: () => void;
}

const owns = (key: string) => Object.prototype.hasOwnProperty.call(PREFERENCE_QUERIES, key);

function queries(doc: Document, key: PreferenceKey): Query[] {
  const view = doc.defaultView;
  if (typeof view?.matchMedia !== 'function') return [];
  const [feature, values] = PREFERENCE_QUERIES[key];
  try {
    return values.map((value) => ({
      value,
      media: view.matchMedia(`(${feature}: ${value})`),
    }));
  } catch {
    return [];
  }
}

function sample(key: PreferenceKey, entries: readonly Query[]): PreferenceValue {
  const matches = entries.filter((entry) => entry.media.matches);
  // No match is unsupported/unknown. Conflicting matches are not affirmative evidence either.
  return matches.length === 1 ? normalizePreference(key, matches[0]!.value) : 'unknown';
}

/** One source per Document and getter realm. Only demanded keys retain listeners. */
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
    if (!owns(key)) return 'unknown';
    const state = this.#observed.get(key);
    return state ? sample(key, state.entries) : sample(key, queries(this.#doc, key));
  }

  subscribe(
    keys: readonly PreferenceKey[],
    invalidate: () => void,
    signal?: AbortSignal
  ): () => void {
    if (signal?.aborted) return () => {};
    const listener: Listener = {
      keys: [...new Set(keys)].filter(owns),
      invalidate,
    };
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
    const needed = new Set([...this.#listeners].flatMap((listener) => listener.keys));
    for (const [key, state] of this.#observed) {
      if (needed.has(key)) continue;
      this.#observed.delete(key);
      for (const { media } of state.entries) media.removeEventListener('change', state.onChange);
    }
    for (const key of needed) {
      if (this.#observed.has(key)) continue;
      const entries = queries(this.#doc, key);
      // A readable but unobservable query cannot supply a current preference lease.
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
          for (const [activeKey, active] of this.#observed) {
            if (!active.entries.length) continue;
            const next = sample(activeKey, active.entries);
            if (next !== active.value) {
              active.value = next;
              changed.add(activeKey);
            }
          }
          for (const listener of [...this.#listeners]) {
            if (
              !this.#listeners.has(listener) ||
              !listener.keys.some((changedKey) => changed.has(changedKey))
            )
              continue;
            try {
              listener.invalidate();
            } catch (error) {
              // One consumer cannot starve another; preserve ordinary asynchronous error reporting.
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

/** The optional getter must read the same Document realm as this source. */
export function createDefaultWebPreferenceSource(
  getter?: (key: string) => unknown,
  doc = typeof document === 'undefined' ? undefined : document
): WebPreferenceSource | undefined {
  if (!doc) return undefined;
  let source = sources.get(doc);
  if (!source) {
    source = new DocumentPreferenceSource(doc);
    sources.set(doc, source);
  }
  return {
    get: (key) => {
      try {
        return normalizePreference(key, getter ? getter(key) : source!.get(key));
      } catch {
        return 'unknown' as PreferenceValue<typeof key>;
      }
    },
    subscribe: source.subscribe.bind(source),
  };
}

export function normalizePreference<Key extends PreferenceKey>(
  key: Key,
  value: unknown
): PreferenceValue<Key> {
  if (!owns(key)) return 'unknown' as PreferenceValue<Key>;
  const values = PREFERENCE_QUERIES[key][1] as readonly string[];
  return (
    typeof value === 'string' && values.includes(value) ? value : 'unknown'
  ) as PreferenceValue<Key>;
}

export function preferenceSnapshot(
  source: WebPreferenceSource | undefined,
  keys: readonly PreferenceKey[]
): PreferenceSnapshot {
  const values = {} as PreferenceSnapshot;
  for (const key of Object.keys(PREFERENCE_QUERIES) as PreferenceKey[]) {
    const value =
      keys.includes(key) && source ? normalizePreference(key, source.get(key)) : 'unknown';
    Object.defineProperty(values, key, {
      value,
      enumerable: true,
    });
  }
  return Object.freeze(values);
}

/** Observes only the demanded host preference keys across attach/update/abort epochs. */
export class PreferenceObserver {
  readonly #keys: readonly PreferenceKey[];
  #last: PreferenceValue[];
  #source?: WebPreferenceSource;
  #root?: HTMLElement;
  #signal?: AbortSignal;
  #publish?: (values: readonly PreferenceValue[]) => void;
  #unsub?: () => void;

  constructor(keys: readonly PreferenceKey[]) {
    this.#keys = [...keys];
    this.#last = this.#keys.map(() => 'unknown');
  }

  attach(
    root: HTMLElement,
    signal: AbortSignal,
    publish: (values: readonly PreferenceValue[]) => void,
    source?: WebPreferenceSource
  ): void {
    this.#teardown();
    if (signal.aborted) return;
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
    this.#unsub?.();
    this.#unsub = undefined;
    this.#bind();
  }

  readonly #onAbort = () => {
    this.#teardown();
  };

  #teardown(): void {
    this.#signal?.removeEventListener('abort', this.#onAbort);
    this.#unsub?.();
    this.#unsub = undefined;
    this.#root = undefined;
    this.#signal = undefined;
    this.#publish = undefined;
    this.#last = this.#keys.map(() => 'unknown');
  }

  #activeSource(): WebPreferenceSource | undefined {
    return this.#source ?? createDefaultWebPreferenceSource(undefined, this.#root?.ownerDocument);
  }

  #bind(): void {
    if (!this.#signal || this.#signal.aborted) return;
    const active = this.#activeSource();
    if (active) {
      this.#unsub = active.subscribe(this.#keys, () => this.#sync(), this.#signal);
    }
    this.#sync();
  }

  #sync(): void {
    if (!this.#publish || !this.#signal || this.#signal.aborted) return;
    const active = this.#activeSource();
    const next = this.#keys.map((key) =>
      active ? normalizePreference(key, active.get(key)) : ('unknown' as const)
    );
    if (next.length === this.#last.length && next.every((value, i) => value === this.#last[i])) {
      return;
    }
    this.#last = next;
    this.#publish(next);
  }
}
