import { DisposedInstanceError } from './actions.ts';

type Lease<T> = () => T;
type Entry<T> = {
  readonly node: Element;
  readonly read: Lease<T>;
  readonly surface?: () => Element | null;
};
type Listener<Roles> = (parts: readonly Lease<Roles[keyof Roles]>[]) => void;

/** Membership follows the logical root. Compare positions only within one host tree. */
export class PartDomain<Roles> {
  readonly #members = new Map<keyof Roles, Set<Entry<Roles[keyof Roles]>>>();
  readonly #listeners = new Map<keyof Roles, Set<Listener<Roles>>>();
  readonly #trees = new Map<Node, MutationObserver>();
  #pending = false;

  #ordered<K extends keyof Roles>(role: K) {
    const trees = new Map<Node, Entry<Roles[keyof Roles]>[]>();
    for (const entry of this.#members.get(role) ?? []) {
      if (!entry.node.isConnected) continue;
      const tree = entry.node.getRootNode();
      const group = trees.get(tree);
      if (group) group.push(entry);
      else trees.set(tree, [entry]);
    }
    const parts: Entry<Roles[keyof Roles]>[] = [];
    for (const entries of trees.values()) {
      entries.sort((a, b) => {
        const position = a.node.compareDocumentPosition(b.node);
        if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
      });
      parts.push(...entries);
    }
    return parts;
  }

  partsOf<K extends keyof Roles>(role: K): readonly Lease<Roles[K]>[] {
    return this.#ordered(role).map((e) => e.read as Lease<Roles[K]>);
  }
  surfacesOf<K extends keyof Roles>(role: K) {
    return this.#ordered(role).flatMap((e) => {
      const surface = e.surface ? e.surface() : e.node;
      return surface instanceof HTMLElement && surface.isConnected ? [surface] : [];
    });
  }
  #changed = () => {
    if (this.#pending) return;
    this.#pending = true;
    queueMicrotask(() => {
      this.#pending = false;
      this.#observe();
      for (const [role, listeners] of this.#listeners) {
        const next = this.partsOf(role);
        for (const check of [...listeners]) if (listeners.has(check)) check(next);
      }
    });
  };

  #observe() {
    const trees = new Set<Node>();
    for (const role of this.#listeners.keys()) {
      for (const { node } of this.#members.get(role) ?? []) trees.add(node.getRootNode());
    }
    for (const [tree, observer] of this.#trees) {
      if (trees.has(tree)) continue;
      observer.disconnect();
      this.#trees.delete(tree);
    }
    for (const tree of trees) {
      if (this.#trees.has(tree)) continue;
      const observer = new MutationObserver(this.#changed);
      observer.observe(tree, { subtree: true, childList: true });
      this.#trees.set(tree, observer);
    }
  }

  join<K extends keyof Roles>(
    role: K,
    node: Element,
    read: Lease<Roles[K]>,
    surface?: () => Element | null
  ) {
    let group = this.#members.get(role);
    if (!group) this.#members.set(role, (group = new Set()));
    const entry = { node, read, surface };
    group.add(entry);
    this.#changed();
    return () => {
      group.delete(entry);
      if (!group.size) this.#members.delete(role);
      this.#changed();
    };
  }

  subscribe<K extends keyof Roles>(role: K, callback: (parts: readonly Lease<Roles[K]>[]) => void) {
    let previous = this.partsOf(role);
    const check: Listener<Roles> = (projection) => {
      const next = projection as readonly Lease<Roles[K]>[];
      if (previous.length === next.length && next.every((read, i) => read === previous[i])) return;
      previous = next;
      callback(next);
    };
    let listeners = this.#listeners.get(role);
    if (!listeners) this.#listeners.set(role, (listeners = new Set()));
    listeners.add(check);
    this.#observe();
    return () => {
      listeners.delete(check);
      if (!listeners.size) this.#listeners.delete(role);
      this.#changed();
    };
  }
}

function partLease<T>(surface: T | undefined) {
  return {
    read() {
      if (surface === undefined) throw new DisposedInstanceError();
      return surface;
    },
    revoke() {
      surface = undefined;
    },
  };
}

/** A claim lends its typed surface only for its current membership. */
export class PartParticipant<Roles, K extends keyof Roles> {
  readonly #role: K;
  #domain?: PartDomain<Roles>;
  #read?: Lease<Roles[K]>;
  #install?: () => void;
  #leave?: () => void;

  constructor(role: K, root: boolean) {
    this.#role = role;
    if (root) this.#domain = new PartDomain();
  }
  get domain() {
    return this.#domain;
  }
  bind(domain: PartDomain<Roles> | undefined) {
    if (domain === this.#domain) return;
    this.#leave?.();
    this.#domain = domain;
    this.#install?.();
  }
  partsOf<R extends keyof Roles>(role: R) {
    if (!this.#domain) throw new Error(`Missing anatomy root for ${String(this.#role)}.`);
    return this.#domain.partsOf(role);
  }
  indexOfSelf() {
    const parts = this.partsOf(this.#role);
    return this.#read ? parts.indexOf(this.#read) : -1;
  }
  attach(
    node: Element,
    signal: AbortSignal,
    surface: Roles[K],
    subscribe?: (domain: PartDomain<Roles>) => readonly (() => void)[],
    target?: () => Element | null
  ) {
    const install = () => {
      const domain = this.#domain;
      if (!domain) return;
      const { read, revoke } = partLease(surface);
      this.#read = read;
      const leave = domain.join(this.#role, node, read, target);
      const stops = subscribe?.(domain) ?? [];
      this.#leave = () => {
        revoke();
        this.#read = undefined;
        this.#leave = undefined;
        for (const stop of stops) stop();
        leave();
      };
    };
    this.#install = install;
    install();
    signal.addEventListener(
      'abort',
      () => {
        this.#leave?.();
        this.#install = undefined;
      },
      { once: true }
    );
  }
}
