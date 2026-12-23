export function createManualPreferenceSource(initial = {}) {
  const values = { ...initial };
  const listeners = new Set();
  return {
    get(key) {
      return Object.hasOwn(values, key) ? values[key] : 'unknown';
    },
    subscribe(_keys, invalidate, signal) {
      if (signal?.aborted) return () => {};
      listeners.add(invalidate);
      const off = () => {
        listeners.delete(invalidate);
        signal?.removeEventListener('abort', off);
      };
      signal?.addEventListener('abort', off, { once: true });
      return off;
    },
    set(key, value) {
      values[key] = value;
      for (const listener of [...listeners]) listener();
    },
  };
}
