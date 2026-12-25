const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

type DocumentSignalHub = {
  listeners: Set<() => void>;
  observer?: MutationObserver;
  media?: MediaQueryList;
  mediaListener?: () => void;
  connected: boolean;
};

const hubs = new WeakMap<Document, DocumentSignalHub>();

function emitHubSignal(hub: DocumentSignalHub) {
  for (const listener of [...hub.listeners]) {
    if (!hub.listeners.has(listener)) continue;
    try {
      listener();
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}

function disconnectHub(hub: DocumentSignalHub) {
  try {
    hub.observer?.disconnect();
  } catch {}
  if (hub.media && hub.mediaListener) {
    try {
      hub.media.removeEventListener('change', hub.mediaListener);
    } catch {}
  }
  hub.observer = undefined;
  hub.media = undefined;
  hub.mediaListener = undefined;
  hub.connected = false;
}

function connectHub(doc: Document, hub: DocumentSignalHub) {
  hub.connected = true;
  try {
    const view = doc.defaultView;
    const ObserverCtor =
      view?.MutationObserver ??
      (typeof MutationObserver === 'function' ? MutationObserver : undefined);
    if (typeof ObserverCtor === 'function' && doc.documentElement) {
      const observer = new ObserverCtor(() => emitHubSignal(hub));
      hub.observer = observer;
      observer.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-theme'],
      });
    }
    const media = view?.matchMedia?.(DARK_MEDIA_QUERY);
    if (typeof media?.addEventListener === 'function') {
      const mediaListener = () => emitHubSignal(hub);
      hub.media = media;
      hub.mediaListener = mediaListener;
      media.addEventListener('change', mediaListener);
    }
  } catch (error) {
    disconnectHub(hub);
    hub.listeners.clear();
    throw error;
  }
}

/**
 * Shared per-document observation of root theme markers and the dark system
 * query. Both the colorScheme source and the paired preference source observe
 * the same physical inputs, so one Document retains one root observer and one
 * dark media-query listener until the last subscriber releases.
 */
export function acquireWebColorSchemeSignals(
  doc: Document,
  listener: () => void
): { release(): void } {
  let hub = hubs.get(doc);
  if (!hub) {
    hub = { listeners: new Set(), connected: false };
    hubs.set(doc, hub);
  }
  const state = hub;
  state.listeners.add(listener);
  try {
    if (!state.connected) connectHub(doc, state);
  } catch (error) {
    state.listeners.delete(listener);
    throw error;
  }
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      if (!state.listeners.delete(listener)) return;
      if (state.listeners.size === 0 && state.connected) disconnectHub(state);
    },
  };
}
