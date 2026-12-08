import { resolveWebColorScheme } from './web-preferences';

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';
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
  let observer: MutationObserver | undefined;
  let media: MediaQueryList | undefined;
  let onChange: (() => void) | undefined;
  let generation = 0;
  let pending = false;
  let lastValue: ReturnType<typeof resolveWebColorScheme>;

  const teardown = () => {
    ++generation;
    pending = false;
    observer?.disconnect();
    if (onChange) media?.removeEventListener?.('change', onChange);
    observer = media = onChange = undefined;
  };

  return {
    subscribe(invalidate: () => void) {
      const listener = () => invalidate();
      listeners.add(listener);

      if (listeners.size === 1) {
        const current = ++generation;
        lastValue = resolveWebColorScheme(doc);
        onChange = () => {
          if (current !== generation || pending) return;
          pending = true;
          queueMicrotask(() => {
            if (current !== generation) return;
            pending = false;
            const nextValue = resolveWebColorScheme(doc);
            if (nextValue === lastValue) return;
            lastValue = nextValue;
            notifyColorSchemeListeners(listeners);
          });
        };
        const Observer = doc.defaultView?.MutationObserver ?? MutationObserver;
        try {
          observer = new Observer(onChange);
          observer.observe(doc.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'data-theme'],
          });
          const next = doc.defaultView?.matchMedia?.(DARK_MEDIA_QUERY);
          if (typeof next?.addEventListener === 'function') {
            next.addEventListener('change', onChange);
            media = next;
          }
        } catch (error) {
          listeners.delete(listener);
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
