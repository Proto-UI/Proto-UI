export const PREFERENCE_QUERIES = {
  'preference.reducedMotion': ['prefers-reduced-motion', ['no-preference', 'reduce']],
  'preference.reducedTransparency': ['prefers-reduced-transparency', ['no-preference', 'reduce']],
  'preference.contrast': ['prefers-contrast', ['no-preference', 'less', 'more', 'custom']],
  'preference.forcedColors': ['forced-colors', ['none', 'active']],
  'preference.colorScheme': ['prefers-color-scheme', ['light', 'dark']],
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

type Query = { readonly value: PreferenceValue; readonly media: MediaQueryList };
type Listener = { readonly keys: readonly PreferenceKey[]; readonly invalidate: () => void };
type Observed = {
  entries: readonly Query[];
  cleanup?: () => void;
  value: PreferenceValue;
  onChange: () => void;
};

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

function queries(doc: Document, key: PreferenceKey): Query[] {
  const [feature, values] = PREFERENCE_QUERIES[key];
  const view = doc.defaultView;
  if (!feature || typeof view?.matchMedia !== 'function') return [];
  try {
    const entries = values.map((value) => ({
      value,
      media: view.matchMedia(`(${feature}: ${value})`),
    }));
    return entries.every(
      ({ media }) =>
        typeof media.addEventListener === 'function' &&
        typeof media.removeEventListener === 'function'
    )
      ? entries
      : [];
  } catch {
    return [];
  }
}

/** Attributes with which a document forces a preference. The system answers for the others. */
const MARKERS: Partial<Record<PreferenceKey, readonly string[]>> = {
  'preference.colorScheme': ['class', 'data-theme'],
  'preference.controlProfile': ['data-control-profile'],
};

function readDocumentMarker(doc: Document, key: PreferenceKey): PreferenceValue | undefined {
  const root = doc.documentElement;
  if (!root) return undefined;
  if (key === 'preference.controlProfile') {
    const profile = root.dataset?.controlProfile;
    return profile === 'coarse' || profile === 'fine' ? profile : undefined;
  }
  if (key !== 'preference.colorScheme') return undefined;
  const theme = root.dataset?.theme;
  if (theme === 'dark' || root.classList?.contains('dark')) return 'dark';
  if (theme === 'light' || root.classList?.contains('light')) return 'light';
  return undefined;
}

function sample(key: PreferenceKey, entries: readonly Query[], doc: Document): PreferenceValue {
  if (key === 'styleSupport.backdropBlur4px')
    return normalizePreference(key, supportsBackdropBlur(doc));
  let match: PreferenceValue | undefined;
  try {
    if (key === 'preference.viewport') {
      const width = doc.defaultView?.innerWidth ?? -1;
      if (!Number.isFinite(width) || width < 0) return 'unknown';
      return width >= 768 ? 'wide' : 'compact';
    }
    const explicit = readDocumentMarker(doc, key);
    if (explicit) return explicit;
    for (const { media, value } of entries) {
      const matches = media.matches;
      if (matches === false) continue;
      if (matches !== true || match !== undefined) return 'unknown';
      match = value;
    }
  } catch {
    return 'unknown';
  }
  return match ?? 'unknown';
}

function createDocumentSource(doc: Document) {
  const listeners = new Set<Listener>();
  const observed = new Map<PreferenceKey, Observed>();
  let generation = 0;
  let pending = false;

  function read(key: PreferenceKey): PreferenceValue {
    const state = observed.get(key);
    if (key === 'preference.viewport' && !state?.cleanup) return 'unknown';
    return sample(key, state?.entries ?? queries(doc, key), doc);
  }

  function flush(current: number) {
    if (current !== generation) return;
    pending = false;
    const changed = new Set<PreferenceKey>();
    for (const [key, state] of observed) {
      if (!state.entries.length && !state.cleanup) continue;
      const next = read(key);
      if (next !== state.value) {
        state.value = next;
        changed.add(key);
      }
    }
    for (const listener of [...listeners]) {
      if (!listeners.has(listener) || !listener.keys.some((key) => changed.has(key))) continue;
      try {
        listener.invalidate();
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  function reconcile() {
    const needed = new Set([...listeners].flatMap((listener) => listener.keys));
    for (const [key, state] of observed) {
      if (needed.has(key)) continue;
      observed.delete(key);
      try {
        state.cleanup?.();
      } catch {}
      for (const { media } of state.entries) media.removeEventListener('change', state.onChange);
    }
    for (const key of needed) {
      if (observed.has(key)) continue;
      const current = generation;
      const state: Observed = {
        entries: queries(doc, key),
        value: 'unknown',
        onChange() {
          if (observed.get(key) !== state || pending) return;
          pending = true;
          queueMicrotask(() => flush(current));
        },
      };
      observed.set(key, state);
      const markers = MARKERS[key];
      const view = doc.defaultView;
      try {
        if (key === 'preference.viewport' && typeof view?.removeEventListener === 'function') {
          view.addEventListener('resize', state.onChange);
          state.cleanup = () => view.removeEventListener('resize', state.onChange);
        } else if (markers && doc.documentElement) {
          const Observer = view?.MutationObserver ?? globalThis.MutationObserver;
          const observer = new Observer(state.onChange);
          state.cleanup = () => observer.disconnect();
          observer.observe(doc.documentElement, {
            attributes: true,
            attributeFilter: [...markers],
          });
        }
      } catch {
        state.cleanup?.();
        state.cleanup = undefined;
      }
      try {
        for (const { media } of state.entries) media.addEventListener('change', state.onChange);
      } catch {
        // A partially observed alternative set cannot establish a live preference.
        for (const { media } of state.entries) media.removeEventListener('change', state.onChange);
        state.entries = [];
      }
      state.value = read(key);
    }
  }

  function subscribe(keys: readonly PreferenceKey[], invalidate: () => void, signal?: AbortSignal) {
    if (signal?.aborted) return () => {};
    const listener = { keys: keys.filter(isPreferenceKey), invalidate };
    listeners.add(listener);
    reconcile();
    function unsubscribe() {
      if (!listeners.delete(listener)) return;
      signal?.removeEventListener('abort', unsubscribe);
      if (!listeners.size) {
        ++generation;
        pending = false;
      }
      reconcile();
    }
    signal?.addEventListener('abort', unsubscribe, { once: true });
    if (signal?.aborted) unsubscribe();
    return unsubscribe;
  }
  return { read, subscribe };
}

const sources = new WeakMap<Document, ReturnType<typeof createDocumentSource>>();

export function createDefaultWebPreferenceSource(
  getter?: (key: string) => unknown,
  doc: Document | undefined = globalThis.document
): WebPreferenceSource | undefined {
  if (!doc) return undefined;
  let source = sources.get(doc);
  if (!source) sources.set(doc, (source = createDocumentSource(doc)));
  const { read, subscribe } = source;
  return {
    get: (key) => {
      try {
        return normalizePreference(key, getter ? getter(key) : read(key));
      } catch {
        return 'unknown' as PreferenceValue<typeof key>;
      }
    },
    subscribe,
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
  #root?: HTMLElement;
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
    if (!this.#root || !this.#signal || this.#signal.aborted) return;
    if (source === this.#source && (source || this.#document === this.#root.ownerDocument)) return;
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
    if (!this.#root || !this.#signal || this.#signal.aborted) return;
    const gen = ++this.#generation;
    this.#document = this.#source ? undefined : this.#root.ownerDocument;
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
