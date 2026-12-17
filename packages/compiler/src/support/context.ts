import { MissingProviderError } from '@proto.ui/module-context/web';

export * from '@proto.ui/module-context/web';

/** Validate an injected Context getter at instance creation and check each host read. */
export function requireContextReader<T>(
  source: unknown,
  debugName: string,
  origin: string,
  read: (value: unknown) => T
): () => T {
  if (typeof source !== 'function') throw new MissingProviderError({ debugName }, origin);
  const get = source as () => unknown;
  return () => read(get());
}
