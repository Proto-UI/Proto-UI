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
