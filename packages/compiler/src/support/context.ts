import { MissingProviderError } from '@proto.ui/module-context/web';

export * from '@proto.ui/module-context/web';

const OPTION_NONE = /* @__PURE__ */ Object.freeze({ kind: 'none' as const });

export type ContextOption<T> =
  | { readonly kind: 'none' }
  | { readonly kind: 'some'; readonly value: T };

export const absentContext = (): { readonly kind: 'none' } => OPTION_NONE;

export const someContext =
  <T>(read: () => T): (() => ContextOption<T>) =>
  () =>
    Object.freeze({ kind: 'some' as const, value: read() });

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

/** Read an optionally injected Context getter as a typed Option<T> without throwing when absent. */
export function optionalContextReader<T>(
  source: unknown,
  read: (value: unknown) => T
): () => ContextOption<T> {
  if (typeof source !== 'function') return absentContext;
  const get = source as () => unknown;
  return () => Object.freeze({ kind: 'some' as const, value: read(get()) });
}
