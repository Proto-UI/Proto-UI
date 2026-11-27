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

export class ContextSource<T> implements ProvidedContext<T> {
  #value: T;
  readonly #same: (before: T, after: T) => boolean;
  readonly #listeners = new Set<() => void>();

  constructor(initial: T, same: (before: T, after: T) => boolean) {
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
    this.#listeners.clear();
  }
}

export interface NativeContext<T, Identity extends symbol = symbol> {
  readonly identity: Identity;
  readonly debugName: string;
  readonly check: (value: unknown) => T;
  readonly same: (before: T, after: T) => boolean;
  createSource(value: T): ProvidedContext<T>;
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
    createSource(value: T): ProvidedContext<T> {
      return new ContextSource(check(value), same);
    },
  });
}

export function requireInjectedContext<T>(
  found: ContextValue<T> | undefined,
  channel: NativeContext<T, symbol>,
  origin: string
): ContextValue<T> {
  if (!found) throw new MissingProviderError(channel.debugName, origin);
  return found;
}
