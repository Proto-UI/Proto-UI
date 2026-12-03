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
