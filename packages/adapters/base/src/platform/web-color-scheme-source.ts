import { resolveWebColorScheme } from './web-preferences';
import { acquireWebColorSchemeSignals } from './web-color-scheme-signals';

const documentSources = new WeakMap<Document, ReturnType<typeof createDocumentSource>>();

export function notifyColorSchemeListeners(listeners: Set<() => void>): void {
  for (const listener of [...listeners]) {
    if (!listeners.has(listener)) continue;
    try {
      listener();
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}

function createDocumentSource(doc: Document) {
  const listeners = new Set<() => void>();
  let signals: { release(): void } | undefined;
  let onChange: (() => void) | undefined;
  let generation = 0;
  let lastValue: ReturnType<typeof resolveWebColorScheme>;

  const teardown = () => {
    ++generation;
    const lease = signals;
    signals = undefined;
    lease?.release();
    onChange = undefined;
  };

  return {
    subscribe(invalidate: () => void) {
      const listener = () => invalidate();
      listeners.add(listener);

      if (listeners.size === 1) {
        const current = ++generation;
        lastValue = resolveWebColorScheme(doc);
        onChange = () => {
          if (current !== generation) return;
          const nextValue = resolveWebColorScheme(doc);
          if (nextValue === lastValue) return;
          lastValue = nextValue;
          // Now, not a microtask later: whoever measures the page after the same change would
          // start transitions from the new colors with the old rules.
          notifyColorSchemeListeners(listeners);
        };
        try {
          signals = acquireWebColorSchemeSignals(doc, onChange);
        } catch (error) {
          listeners.clear();
          try {
            teardown();
          } catch {}
          throw error;
        }
      }

      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        teardown();
      };
    },
  };
}

/** Pairs the default reader with a lazy, shared document-theme notification source. */
export function createDefaultWebColorSchemeSource(
  getter: (key: string) => unknown,
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document
) {
  if (!doc || (!doc.defaultView?.MutationObserver && typeof MutationObserver === 'undefined'))
    return undefined;

  let source = documentSources.get(doc);
  if (!source) {
    source = createDocumentSource(doc);
    documentSources.set(doc, source);
  }
  return { getter, subscribe: source.subscribe };
}
