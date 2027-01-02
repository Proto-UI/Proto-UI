import { readWebViewportWidth } from './web-viewport-source';
import { acquireWebColorSchemeSignals } from './web-color-scheme-signals';

/** Bounded draft preference inputs. This does not describe material rendering support. */
export const WEB_PREFERENCE_QUERIES = {
  'preference.reducedMotion': ['prefers-reduced-motion', ['no-preference', 'reduce']],
  'preference.reducedTransparency': ['prefers-reduced-transparency', ['no-preference', 'reduce']],
  'preference.contrast': ['prefers-contrast', ['no-preference', 'less', 'more', 'custom']],
  'preference.forcedColors': ['forced-colors', ['none', 'active']],
  'preference.colorScheme': ['prefers-color-scheme', ['light', 'dark']],
  'preference.controlProfile': ['pointer', ['coarse', 'fine']],
  'preference.viewport': [undefined, ['compact', 'wide']],
} as const;
type WebPreferenceKey = keyof typeof WEB_PREFERENCE_QUERIES;
type Query = { value: string; media: MediaQueryList };
const sources = new WeakMap<Document, ReturnType<typeof createDocumentSource>>();

function queries(doc: Document, key: WebPreferenceKey): Query[] {
  const [feature, values] = WEB_PREFERENCE_QUERIES[key];
  const view = doc.defaultView;
  if (!feature || typeof view?.matchMedia !== 'function') return [];
  try {
    return values.map((value) => ({ value, media: view.matchMedia(`(${feature}: ${value})`) }));
  } catch {
    return [];
  }
}
function sample(entries: readonly Query[]): string {
  let match: string | undefined;
  try {
    for (const entry of entries) {
      const matches = entry.media.matches;
      if (matches === false) continue;
      // No match, non-boolean, or conflicting matches are not affirmative evidence.
      if (matches !== true || match !== undefined) return 'unknown';
      match = entry.value;
    }
  } catch {
    return 'unknown';
  }
  return match ?? 'unknown';
}
/** Attributes with which a document forces a preference. The system answers for the others. */
const MARKERS: Partial<Record<WebPreferenceKey, readonly string[]>> = {
  'preference.colorScheme': ['class', 'data-theme'],
  'preference.controlProfile': ['data-control-profile'],
};
function readDocumentMarker(doc: Document, key: WebPreferenceKey): string | undefined {
  const root = doc.documentElement;
  if (key === 'preference.controlProfile') {
    const profile = root?.dataset?.controlProfile;
    return profile === 'coarse' || profile === 'fine' ? profile : undefined;
  }
  if (key !== 'preference.colorScheme') return undefined;
  const theme = root?.dataset?.theme;
  if (theme === 'dark' || root?.classList?.contains('dark')) return 'dark';
  if (theme === 'light' || root?.classList?.contains('light')) return 'light';
  return undefined;
}
function sampleKey(
  doc: Document,
  key: WebPreferenceKey,
  entries: readonly Query[],
  observingResize = false
): string {
  if (key === 'preference.viewport') {
    if (!observingResize) return 'unknown';
    try {
      const width = readWebViewportWidth(doc, 'viewport.width');
      return typeof width !== 'number' ? 'unknown' : width >= 768 ? 'wide' : 'compact';
    } catch {
      return 'unknown';
    }
  }
  return readDocumentMarker(doc, key) ?? sample(entries);
}
export function readWebPreference(doc: Document | undefined, key: string): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(WEB_PREFERENCE_QUERIES, key)) return undefined;
  if (!doc) return 'unknown';
  const typedKey = key as WebPreferenceKey;
  return sources.get(doc)?.read(typedKey) ?? sampleKey(doc, typedKey, queries(doc, typedKey));
}
function createDocumentSource(doc: Document) {
  type Listener = { keys: readonly WebPreferenceKey[]; invalidate: () => void };
  type Observed = {
    entries: Query[];
    listenedMedia: MediaQueryList[];
    signals?: { release(): void };
    observer?: MutationObserver;
    cleanup?: () => void;
    value: string;
    onChange: () => void;
  };
  // Browser or embedding APIs are optional. If one cleanup throws, the rest
  // of the lease must still retire. Consumer errors are reported separately.
  function releaseHost(release: () => void): void {
    try {
      release();
    } catch {
      // Best effort: this host did not complete its cleanup operation.
    }
  }
  function releaseMedia(state: Observed): void {
    const media = state.listenedMedia;
    state.listenedMedia = [];
    for (const entry of media)
      releaseHost(() => entry.removeEventListener('change', state.onChange));
  }
  function releaseSignals(state: Observed): void {
    const signals = state.signals;
    state.signals = undefined;
    if (signals) releaseHost(() => signals.release());
  }
  function releaseObserver(state: Observed): void {
    const observer = state.observer;
    state.observer = undefined;
    if (observer) releaseHost(() => observer.disconnect());
  }
  function releaseResize(state: Observed): void {
    const cleanup = state.cleanup;
    state.cleanup = undefined;
    if (cleanup) releaseHost(cleanup);
  }
  const listeners = new Set<Listener>();
  const observed = new Map<WebPreferenceKey, Observed>();
  let demand = new Set<WebPreferenceKey>();
  let generation = 0;
  let pending = false;
  function reconcileQueries(needed: Set<WebPreferenceKey>) {
    demand = needed;
    for (const [key, state] of observed) {
      if (needed.has(key)) continue;
      observed.delete(key);
      releaseResize(state);
      releaseMedia(state);
      releaseSignals(state);
      releaseObserver(state);
    }
    for (const key of needed) {
      if (observed.has(key)) continue;
      const entries = queries(doc, key);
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
        listenedMedia: [],
        value: 'unknown',
        onChange: () => {},
      };
      state.value = sampleKey(doc, key, state.entries);
      const current = generation;
      state.onChange = () => {
        if (current !== generation || observed.get(key) !== state || pending) return;
        pending = true;
        queueMicrotask(() => {
          if (current !== generation) return;
          pending = false;
          const changed = new Set<WebPreferenceKey>();
          for (const [activeKey, active] of observed) {
            const next = sampleKey(doc, activeKey, active.entries, !!active.cleanup);
            if (next !== active.value) {
              active.value = next;
              changed.add(activeKey);
            }
          }
          for (const listener of [...listeners]) {
            if (!listeners.has(listener) || !listener.keys.some((k) => changed.has(k))) continue;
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
      observed.set(key, state);
      if (key === 'preference.viewport') {
        const view = doc.defaultView;
        try {
          if (
            view &&
            typeof view.addEventListener === 'function' &&
            typeof view.removeEventListener === 'function'
          ) {
            const onResize = () => {
              if (state.cleanup === cleanup) state.onChange();
            };
            const cleanup = () => view.removeEventListener('resize', onResize);
            // Record the disposer before registering: a host can attach and then throw.
            state.cleanup = cleanup;
            view.addEventListener('resize', onResize);
            state.value = sampleKey(doc, key, state.entries, true);
          }
        } catch {
          releaseResize(state);
          state.value = 'unknown';
        }
        continue;
      }
      if (key === 'preference.colorScheme') {
        // Root markers and the dark query ride the shared document color-scheme
        // signals so a document running both colorScheme and preference.colorScheme
        // consumers keeps one root observer and one dark-query listener. The light
        // alternative stays paired for explicit-alternative conflict semantics.
        try {
          const light = state.entries.find((entry) => entry.value === 'light')?.media;
          if (light) {
            state.listenedMedia.push(light);
            light.addEventListener('change', state.onChange);
          }
          state.signals = acquireWebColorSchemeSignals(doc, state.onChange);
        } catch {
          releaseMedia(state);
          releaseSignals(state);
          state.entries = [];
          state.value = sampleKey(doc, key, state.entries);
        }
        continue;
      }
      try {
        for (const { media } of state.entries) {
          state.listenedMedia.push(media);
          media.addEventListener('change', state.onChange);
        }
      } catch {
        releaseMedia(state);
        state.entries = [];
        state.value = sampleKey(doc, key, state.entries);
      }
      const markers = MARKERS[key];
      if (markers && doc.documentElement) {
        const ObserverCtor =
          (doc.defaultView as (Window & { MutationObserver?: typeof MutationObserver }) | null)
            ?.MutationObserver ??
          (typeof MutationObserver === 'function' ? MutationObserver : undefined);
        if (typeof ObserverCtor === 'function') {
          try {
            let observer: MutationObserver | undefined;
            observer = new ObserverCtor(() => {
              if (observer && state.observer === observer) state.onChange();
            });
            // As with media acquisition, own the observer before its operation can fail.
            state.observer = observer;
            observer.observe(doc.documentElement, {
              attributes: true,
              attributeFilter: [...markers],
            });
          } catch {
            releaseObserver(state);
          }
        }
      }
    }
  }
  return {
    read(key: WebPreferenceKey) {
      const state = observed.get(key);
      return state
        ? sampleKey(doc, key, state.entries, !!state.cleanup)
        : sampleKey(doc, key, queries(doc, key));
    },
    subscribe(keys: readonly WebPreferenceKey[], invalidate: () => void) {
      const listener = {
        keys: [...new Set(keys)].filter((key) =>
          Object.prototype.hasOwnProperty.call(WEB_PREFERENCE_QUERIES, key)
        ),
        invalidate,
      };
      listeners.add(listener);
      // New keys append in listener order. Keep each reconciliation's snapshot
      // stable if a host media operation synchronously changes the subscribers.
      reconcileQueries(new Set([...demand, ...listener.keys]));
      return () => {
        if (!listeners.delete(listener)) return;
        if (listeners.size === 0) {
          ++generation;
          pending = false;
        }
        reconcileQueries(new Set([...listeners].flatMap((listener) => listener.keys)));
      };
    },
  };
}
/** The supplied reader must be the default reader for the same Document realm. */
export function createDefaultWebPreferenceSource(
  getter: (key: string) => unknown,
  doc = typeof document === 'undefined' ? undefined : document
) {
  if (!doc) return undefined;
  let source = sources.get(doc);
  if (!source) {
    source = createDocumentSource(doc);
    sources.set(doc, source);
  }
  return { getter, subscribe: source.subscribe };
}
