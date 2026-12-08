import type { RuleMetaGetter } from './caps';

export type KeyedSource<Key extends string> = {
  readonly getter: RuleMetaGetter;
  subscribe(keys: readonly Key[], invalidate: () => void): () => void;
};

type AnyMetaSource<Key extends string> =
  | KeyedSource<Key>
  | { readonly getter: RuleMetaGetter; subscribe(invalidate: () => void): () => void };

/** Private mechanics only: each bounded capability retains its own independent lease. */
export function createKeyedMetaLease<Key extends string>(
  canSubscribe: () => boolean,
  requestStyleReevaluation: () => void,
  unkeyed = false
) {
  let source: AnyMetaSource<Key> | null = null;
  let keys: readonly Key[] = [];
  let unsubscribe: (() => void) | null = null;
  let generation = 0;

  function release(): boolean {
    const changed = source !== null;
    ++generation;
    const dispose = unsubscribe;
    unsubscribe = null;
    source = null;
    keys = [];
    dispose?.();
    return changed;
  }

  return {
    reconcile(
      nextKeys: readonly Key[],
      getter: RuleMetaGetter | null,
      nextSource: AnyMetaSource<Key> | null
    ): void {
      if (!canSubscribe() || nextKeys.length === 0 || !nextSource || nextSource.getter !== getter) {
        const changed = release();
        if (!unkeyed && changed && canSubscribe()) requestStyleReevaluation();
        return;
      }
      if (nextSource === source && unsubscribe && nextKeys.join() === keys.join()) return;
      release();
      const current = generation;
      const onInvalidate = () => {
        if (current !== generation || !unsubscribe || !canSubscribe()) return;
        requestStyleReevaluation();
      };
      const dispose = unkeyed
        ? (nextSource as { subscribe(invalidate: () => void): () => void }).subscribe(onInvalidate)
        : (nextSource as KeyedSource<Key>).subscribe(nextKeys, onInvalidate);
      if (current !== generation || !canSubscribe()) {
        dispose();
        return;
      }
      source = nextSource;
      keys = nextKeys;
      unsubscribe = dispose;
      requestStyleReevaluation();
    },
    release,
    read(key: Key, getter: RuleMetaGetter | null): unknown {
      return canSubscribe() && unsubscribe && source?.getter === getter && keys.includes(key)
        ? getter?.(key)
        : 'unknown';
    },
  };
}
