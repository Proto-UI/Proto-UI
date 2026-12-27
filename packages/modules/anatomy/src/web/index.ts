import { createDomOrderObserver } from './order-observer';
export { createDomOrderObserver } from './order-observer';

export type Lease<T> = (() => T) & { readonly id: string };
let nextWebPartId = 1;
type Entry<T> = {
  readonly node: Element;
  readonly below: (ancestor: object) => boolean;
  readonly read: Lease<T>;
  readonly surface?: () => Element | null;
};
type Listener<Roles> = (parts: readonly Lease<Roles[keyof Roles]>[]) => void;

export class PartDomain<Roles> {
  readonly #members = new Map<keyof Roles, Set<Entry<Roles[keyof Roles]>>>();
  readonly #listeners = new Map<keyof Roles, Set<Listener<Roles>>>();
  readonly #trees = new Map<Node, () => void>();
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
        const pos = a.node.compareDocumentPosition(b.node);
        return pos & Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : pos & Node.DOCUMENT_POSITION_PRECEDING
            ? 1
            : 0;
      });
      parts.push(...entries);
    }
    return parts;
  }

  partsOf<K extends keyof Roles>(role: K): readonly Lease<Roles[K]>[] {
    return this.#ordered(role).map((e) => e.read as Lease<Roles[K]>);
  }
  descendantsOf<K extends keyof Roles>(ancestor: object, role: K): readonly Lease<Roles[K]>[] {
    for (const [ownerRole, members] of this.#members) {
      for (const entry of members) {
        if (entry.read !== ancestor) continue;
        if (!this.#ordered(ownerRole).includes(entry)) return [];
        return this.#ordered(role)
          .filter((child) => child.below(ancestor))
          .map((child) => child.read as Lease<Roles[K]>);
      }
    }
    return [];
  }
  surfacesOf<K extends keyof Roles>(role: K) {
    return this.#ordered(role).flatMap((e) => {
      const s = e.surface ? e.surface() : e.node;
      return s instanceof HTMLElement && s.isConnected ? [s] : [];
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
      for (const { node } of this.#members.get(role) ?? []) {
        const tree = node.isConnected ? node.getRootNode() : node.ownerDocument;
        if (tree) trees.add(tree);
      }
    }
    for (const [tree, stop] of this.#trees) {
      if (trees.has(tree)) continue;
      stop();
      this.#trees.delete(tree);
    }
    for (const tree of trees) {
      if (!this.#trees.has(tree))
        this.#trees.set(tree, createDomOrderObserver(tree as never, this.#changed));
    }
  }
  join<K extends keyof Roles>(
    role: K,
    node: Element,
    read: Lease<Roles[K]>,
    surface?: () => Element | null,
    below: (ancestor: object) => boolean = () => false
  ) {
    let group = this.#members.get(role);
    if (!group) this.#members.set(role, (group = new Set()));
    const entry = { node, read, surface, below };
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
      if (previous.length === next.length && next.every((r, i) => r === previous[i])) return;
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

export class PartParticipant<Roles, K extends keyof Roles> {
  readonly #role: K;
  readonly #onDisposed: () => Error;
  readonly #id = `pui-part-${nextWebPartId++}`;
  #domain?: PartDomain<Roles>;
  // Context follows the logical owner through portals. Children may attach before their parent binds.
  #parent?: PartParticipant<Roles, keyof Roles>;
  readonly #children = new Set<() => void>();
  #rebind = () => {
    this.#leave?.();
    this.#domain = this.#parent?.domain;
    this.#install?.();
    for (const rebind of this.#children) rebind();
  };
  #read?: Lease<Roles[K]>;
  #generation = 0;
  get viewGeneration() {
    return this.#generation;
  }
  #install?: () => void;
  #leave?: () => void;

  constructor(
    role: K,
    root: boolean,
    onDisposed: () => Error = () => new Error('This component handle has been released.')
  ) {
    this.#role = role;
    this.#onDisposed = onDisposed;
    if (root) this.#domain = new PartDomain();
  }
  get domain() {
    return this.#domain;
  }
  bind(scope: PartDomain<Roles> | PartParticipant<Roles, keyof Roles> | undefined) {
    const parent = scope instanceof PartParticipant ? scope : undefined;
    const domain = scope instanceof PartDomain ? scope : parent?.domain;
    if (parent === this.#parent && domain === this.#domain) return;
    for (let owner = parent; owner; owner = owner.#parent) {
      if (owner === this) throw new Error('Cyclic anatomy scope.');
    }
    if (this.#parent) this.#parent.#children.delete(this.#rebind);
    this.#parent = parent;
    if (parent && this.#install) parent.#children.add(this.#rebind);
    this.#leave?.();
    this.#domain = domain;
    this.#install?.();
    for (const rebind of this.#children) rebind();
  }
  descendantsOf<R extends keyof Roles>(ancestor: object, role: R) {
    return this.#domain?.descendantsOf(ancestor, role) ?? [];
  }
  partsOf<R extends keyof Roles>(role: R) {
    if (!this.#domain) throw new Error(`Missing anatomy root for ${String(this.#role)}.`);
    return this.#domain.partsOf(role);
  }
  indexOfSelf() {
    const parts = this.partsOf(this.#role);
    return this.#read ? parts.indexOf(this.#read) : -1;
  }
  idOfSelf(): string {
    return this.indexOfSelf() >= 0 ? this.#id : '';
  }
  attach(
    node: Element,
    signal: AbortSignal,
    surface: Roles[K],
    subscribe?: (domain: PartDomain<Roles>) => readonly (() => void)[],
    target?: () => Element | null
  ) {
    if (signal.aborted) return;
    this.#leave?.();
    const generation = ++this.#generation;
    if (this.#parent) {
      this.#domain = this.#parent.domain;
      this.#parent.#children.add(this.#rebind);
    }
    const install = () => {
      this.#leave?.();
      const domain = this.#domain;
      if (!domain) return;
      let live: Roles[K] | undefined = surface;
      const read: Lease<Roles[K]> = Object.assign(
        () => {
          if (live === undefined) throw this.#onDisposed();
          return live;
        },
        { id: this.#id }
      );
      this.#read = read;
      const leave = domain.join(this.#role, node, read, target, (ancestor) => {
        for (let parent = this.#parent; parent; parent = parent.#parent) {
          if (parent.#read === ancestor) return true;
        }
        return false;
      });
      const stops = subscribe?.(domain) ?? [];
      this.#leave = () => {
        live = undefined;
        this.#read = this.#leave = undefined;
        for (const stop of stops) stop();
        leave();
      };
    };
    this.#install = install;
    install();
    signal.addEventListener(
      'abort',
      () => {
        if (this.#generation !== generation) return;
        this.#generation++;
        if (this.#parent) this.#parent.#children.delete(this.#rebind);
        this.#leave?.();
        this.#install = undefined;
      },
      { once: true }
    );
  }
}
