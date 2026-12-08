import {
  createDefaultWebColorSchemeSource,
  notifyColorSchemeListeners,
} from '@proto.ui/adapter-base';

export function createRebindableColorSchemeSource(getter: (key: string) => unknown, doc: Document) {
  let source = createDefaultWebColorSchemeSource(getter, doc);
  let unsubscribe: (() => void) | undefined;
  let effective = getter('colorScheme');
  const listeners = new Set<() => void>();
  const notify = () => {
    const next = getter('colorScheme');
    if (next === effective) return;
    effective = next;
    notifyColorSchemeListeners(listeners);
  };
  return {
    getter,
    // A newly projected view samples while its first-render barrier is still
    // owned. Ordinary Document changes keep the source's asynchronous path;
    // this local sample also deduplicates that later notification.
    reconcileForView: notify,
    subscribe(listener: () => void) {
      const empty = !listeners.size;
      listeners.add(listener);
      if (empty) {
        effective = getter('colorScheme');
        unsubscribe = source?.subscribe(notify);
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          const off = unsubscribe;
          unsubscribe = undefined;
          off?.();
        }
      };
    },
    adoptDocument(next: Document) {
      if (doc === next) return;
      doc = next;
      const off = unsubscribe;
      unsubscribe = undefined;
      off?.();
      source = createDefaultWebColorSchemeSource(getter, next);
      unsubscribe = listeners.size ? source?.subscribe(notify) : undefined;
      notify();
    },
  };
}
