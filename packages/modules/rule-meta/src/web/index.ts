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

export const PREFERENCE_VALUES = {
  'preference.reducedMotion': PREFERENCE_QUERIES['preference.reducedMotion'][1],
  'preference.reducedTransparency': PREFERENCE_QUERIES['preference.reducedTransparency'][1],
  'preference.contrast': PREFERENCE_QUERIES['preference.contrast'][1],
  'preference.forcedColors': PREFERENCE_QUERIES['preference.forcedColors'][1],
  'preference.colorScheme': PREFERENCE_QUERIES['preference.colorScheme'][1],
  'styleSupport.backdropBlur4px': PREFERENCE_QUERIES['styleSupport.backdropBlur4px'][1],
  'preference.controlProfile': PREFERENCE_QUERIES['preference.controlProfile'][1],
  'preference.viewport': PREFERENCE_QUERIES['preference.viewport'][1],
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
  entries: readonly Query[];
  observer?: MutationObserver;
  cleanup?: () => void;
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
  if (key === 'styleSupport.backdropBlur4px' && typeof value === 'boolean')
    return (value ? 'supported' : 'unsupported') as PreferenceValue<Key>;
  return (
    (PREFERENCE_QUERIES[key][1] as readonly unknown[]).includes(value) ? value : 'unknown'
  ) as PreferenceValue<Key>;
}

export const normalizePreferenceValue = normalizePreference;

/** Whether the browser of this document blurs a backdrop; `unknown` when it cannot say. */
export function supportsBackdropBlur(doc: Document | undefined): boolean | 'unknown' {
  const css = (doc?.defaultView as (Window & { CSS?: typeof CSS }) | null | undefined)?.CSS;
  if (typeof css?.supports !== 'function') return 'unknown';
  try {
    return css.supports('backdrop-filter', 'blur(4px)');
  } catch {
    return 'unknown';
  }
}

function queries(doc: Document, key: PreferenceKey): Query[] {
  if (key === 'preference.viewport') return [];
  const view = doc.defaultView;
  if (typeof view?.matchMedia !== 'function') return [];
  const [feature, values] = PREFERENCE_QUERIES[key];
  if (!feature) return [];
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

function sampleViewport(doc?: Document): PreferenceValue {
  const width = doc?.defaultView?.innerWidth;
  if (typeof width !== 'number' || !Number.isFinite(width) || width < 0) return 'unknown';
  return width >= 768 ? 'wide' : 'compact';
}

function sample(key: PreferenceKey, entries: readonly Query[], doc?: Document): PreferenceValue {
  if (key === 'styleSupport.backdropBlur4px')
    return normalizePreference(key, supportsBackdropBlur(doc));
  if (key === 'preference.viewport') return sampleViewport(doc);
  const explicit = doc && readDocumentMarker(doc, key);
  if (explicit) return explicit;
  let match: string | undefined;
  try {
    for (const { media, value } of entries) {
      const matches = media.matches;
      if (matches === false) continue;
      if (matches !== true || match !== undefined) return 'unknown';
      match = value;
    }
  } catch {
    return 'unknown';
  }
  return normalizePreference(key, match);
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
    return state
      ? sample(key, state.entries, this.#doc)
      : sample(key, queries(this.#doc, key), this.#doc);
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
      state.observer?.disconnect();
      try {
        state.cleanup?.();
      } catch {}
      for (const { media } of state.entries) media.removeEventListener('change', state.onChange);
    }
    for (const key of needed) {
      if (this.#observed.has(key)) continue;
      const entries = queries(this.#doc, key);
      let observer: MutationObserver | undefined;
      const state: Observed = {
        entries,
        value: 'unknown',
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
            if (!active.entries.length && !active.observer && !active.cleanup) continue;
            const next = sample(k, active.entries, this.#doc);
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
      const markers = MARKERS[key];
      if (markers && this.#doc.documentElement) {
        const Observer =
          this.#doc.defaultView?.MutationObserver ??
          (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined);
        if (Observer) {
          try {
            observer = new Observer(state.onChange);
            observer.observe(this.#doc.documentElement, {
              attributes: true,
              attributeFilter: [...markers],
            });
          } catch {
            observer?.disconnect();
            observer = undefined;
          }
        }
      }
      state.observer = observer;
      if (key === 'preference.viewport') {
        const view = this.#doc.defaultView;
        if (
          view &&
          typeof view.addEventListener === 'function' &&
          typeof view.removeEventListener === 'function'
        ) {
          try {
            view.addEventListener('resize', state.onChange);
            state.cleanup = () => view.removeEventListener('resize', state.onChange);
          } catch {}
        }
      }
      this.#observed.set(key, state);
      if (key === 'preference.viewport') {
        state.value = sample(key, entries, this.#doc);
        continue;
      }
      try {
        for (const { media } of entries) media.addEventListener('change', state.onChange);
      } catch {
        // A partially observed alternative set cannot establish a live preference.
        state.entries = [];
        for (const { media } of entries) media.removeEventListener('change', state.onChange);
        state.value = sample(key, [], this.#doc);
        continue;
      }
      state.value = sample(key, entries, this.#doc);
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
    const active = this.#bound;
    const next = this.#keys.map((key) =>
      active ? normalizePreference(key, active.get(key)) : ('unknown' as const)
    );
    if (gen !== this.#generation) return;
    // Even an all-unknown first snapshot must replace a retained owner's prior values.
    const last = this.#last;
    if (last && next.every((v, i) => v === last[i])) return;
    this.#last = next;
    this.#publish(next);
  }
}
