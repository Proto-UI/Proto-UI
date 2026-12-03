/** Every child element a generated parent composed. Input inside one belongs to it. */
const composed = new WeakSet<Element>();

/** A composed child's class is not registered under any tag. */
export class UnregisteredChildError extends Error {
  readonly code = 'unregistered-child';

  constructor(component: string) {
    super(
      `${component} is composed by another element, so its own class must be registered with customElements.define before that element renders. A subclass registered in its place is a different class.`
    );
    this.name = 'UnregisteredChildError';
  }
}

/** Builds a child with its own constructor, so the consumer's tag stands. */
export function createChild<Child extends HTMLElement>(
  type: new () => Child,
  component: string
): Child {
  if (customElements.getName(type) === null) throw new UnregisteredChildError(component);
  const child = new type();
  composed.add(child);
  return child;
}

/** Whether an input that reached `host` belongs to it: it does not when a child
 * element composed between its target and `host` owns it, as the Adapter routes it. */
export function ownsInput(host: Element, event: Event): boolean {
  for (const target of event.composedPath()) {
    if (target === host) return true;
    if (composed.has(target as Element)) return false;
  }
  return true;
}

/**
 * The DOM has no keyed children. A custom element that composes child
 * components keeps, per host parent and child component, the child element of
 * each key, so a patch retains an instance whose key it still renders and
 * removes one whose key it no longer renders.
 */
export class KeyedChildren<Child extends Element> {
  readonly #create: () => Child;
  #byKey = new Map<string, Child>();
  #kept = new Set<Child>();
  #next = new Map<string, Child>();
  #claimed = new Set<Child>();

  constructor(create: () => Child) {
    this.#create = create;
  }

  /** The child for this key: the one the last patch had for it, or a new one.
   * A key that two siblings share retains only the first of them. */
  claim(key: string): Child {
    const kept = this.#next.has(key) ? undefined : this.#byKey.get(key);
    const child = kept ?? this.#create();
    if (!this.#next.has(key)) this.#next.set(key, child);
    this.#claimed.add(child);
    return child;
  }

  /** Removes every child this patch did not claim. Removal disconnects it,
   * and a custom element retires on a disconnect that lasts past the turn. */
  settle(): void {
    for (const child of this.#kept) if (!this.#claimed.has(child)) child.remove();
    this.#kept = this.#claimed;
    this.#byKey = this.#next;
    this.#claimed = new Set();
    this.#next = new Map();
  }
}

/** Puts children directly before `anchor` in order, moving only those out of
 * place. A move within one turn keeps a custom element's instance. */
export function placeChildren(
  parent: Element,
  anchor: Node | null,
  children: readonly Element[]
): void {
  let next = anchor;
  for (let index = children.length - 1; index >= 0; index--) {
    const child = children[index]!;
    if (child.parentNode !== parent || child.nextSibling !== next) parent.insertBefore(child, next);
    next = child;
  }
}

declare const provided: unique symbol;

/** A nominal Context key on custom elements. The key object is the identity,
 * so two keys with one label stay apart. A provider hands down a read. */
export interface ElementContext<T> {
  readonly debugName: string;
  readonly [provided]?: () => T;
}

export function createElementContext<T>(debugName: string): ElementContext<T> {
  return Object.freeze({ debugName });
}

type Receive<T> = (read: () => T, unsubscribe?: () => void) => void;

/** The request of the community context protocol: a consumer asks its
 * ancestors, nearest first, for the value of one key. */
export class ContextRequestEvent<T> extends Event {
  readonly context: ElementContext<T>;
  readonly contextTarget: Element;
  readonly callback: Receive<T>;
  readonly subscribe: boolean;

  constructor(context: ElementContext<T>, contextTarget: Element, callback: Receive<T>) {
    super('context-request', { bubbles: true, composed: true });
    this.context = context;
    this.contextTarget = contextTarget;
    this.callback = callback;
    this.subscribe = true;
  }
}

/** What one element provides for one key. It answers each request from a
 * descendant with a read of its current value, and tells each subscriber when
 * a write may have changed it. */
export class ElementProvider<T> {
  readonly #read: () => T;
  readonly #subscribers = new Map<Receive<T>, () => void>();

  constructor(host: Element, context: ElementContext<T>, read: () => T) {
    this.#read = read;
    host.addEventListener('context-request', (event) => {
      const request = event as ContextRequestEvent<T>;
      // An element is not its own provider, even when it provides the key it reads.
      if (request.context !== context || request.contextTarget === host) return;
      event.stopPropagation();
      if (!request.subscribe) return request.callback(read);
      const unsubscribe = () => void this.#subscribers.delete(request.callback);
      this.#subscribers.set(request.callback, unsubscribe);
      request.callback(read, unsubscribe);
    });
  }

  publish(): void {
    for (const [receive, unsubscribe] of [...this.#subscribers]) receive(this.#read, unsubscribe);
  }
}

/** Asks the nearest provider of a key above `host` and subscribes to it.
 * Returns how to unsubscribe, or `undefined` where no provider answered. */
export function requestContext<T>(
  host: Element,
  context: ElementContext<T>,
  receive: (read: () => T) => void
): (() => void) | undefined {
  let answered: (() => void) | undefined;
  host.dispatchEvent(
    new ContextRequestEvent(context, host, (read, unsubscribe) => {
      answered ??= unsubscribe ?? (() => {});
      receive(read);
    })
  );
  return answered;
}
