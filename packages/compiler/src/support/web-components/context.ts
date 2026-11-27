export class MissingProviderError extends Error {
  readonly code = 'missing-context';
  readonly debugName: string;
  readonly origin: string;

  constructor(debugName: string, origin: string) {
    super(`${origin}: Missing required Context provider for ${JSON.stringify(debugName)}.`);
    this.name = 'MissingProviderError';
    this.debugName = debugName;
    this.origin = origin;
  }
}

export interface ContextValue<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
}

export interface ProvidedContext<T> extends ContextValue<T> {
  publish(value: T): void;
  dispose(): void;
}

class ContextChannelSource<T> implements ProvidedContext<T> {
  #value: T;
  readonly #same: (before: T, after: T) => boolean;
  readonly #listeners = new Set<() => void>();
  readonly #host: Node;
  readonly #identity: symbol;

  constructor(host: Node, identity: symbol, initial: T, same: (before: T, after: T) => boolean) {
    this.#host = host;
    this.#identity = identity;
    this.#value = initial;
    this.#same = same;
  }

  getSnapshot(): T {
    return this.#value;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  publish(next: T): void {
    if (this.#same(this.#value, next)) return;
    this.#value = next;
    for (const listener of [...this.#listeners]) listener();
  }

  dispose(): void {
    const map = providers.get(this.#host);
    if (map?.get(this.#identity) === this) {
      map.delete(this.#identity);
      if (map.size === 0) providers.delete(this.#host);
    }
    this.#listeners.clear();
  }
}

const providers = new WeakMap<Node, Map<symbol, ContextChannelSource<unknown>>>();

export interface NativeContext<T, Identity extends symbol = symbol> {
  readonly identity: Identity;
  readonly debugName: string;
  readonly check: (value: unknown) => T;
  readonly same: (before: T, after: T) => boolean;
  provide(host: Node, value: T): ProvidedContext<T>;
}

export function createNativeContext<T, Identity extends symbol>(
  identity: Identity,
  debugName: string,
  check: (value: unknown) => T,
  same: (before: T, after: T) => boolean
): NativeContext<T, Identity> {
  return Object.freeze({
    identity,
    debugName,
    check,
    same,
    provide(host: Node, value: T): ProvidedContext<T> {
      const checked = check(value);
      return registerProvidedContext(host, identity, checked, same);
    },
  });
}

export function registerProvidedContext<T>(
  host: Node,
  identity: symbol,
  initial: T,
  same: (before: T, after: T) => boolean
): ProvidedContext<T> {
  const source = new ContextChannelSource(host, identity, initial, same);
  let map = providers.get(host);
  if (!map) {
    map = new Map();
    providers.set(host, map);
  }
  map.set(identity, source as ContextChannelSource<unknown>);
  return source;
}

export function resolveRequiredContext<T>(
  host: Node,
  channel: NativeContext<T, symbol>,
  origin: string
): ContextValue<T> {
  let cursor: Node | null = host.parentNode ?? (host instanceof ShadowRoot ? host.host : null);
  while (cursor) {
    const found = providers.get(cursor)?.get(channel.identity);
    if (found) return found as ContextValue<T>;
    cursor = cursor.parentNode ?? (cursor instanceof ShadowRoot ? cursor.host : null);
  }
  throw new MissingProviderError(channel.debugName, origin);
}
