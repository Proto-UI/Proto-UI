import { createDomOrderObserver } from './order-observer';
export { createDomOrderObserver } from './order-observer';

export type Lease<T> = (() => T) & { readonly id: string };
let nextWebPartId = 1;
// Only an attached participant may attest to its logical nearest owner.
// Low-level domain registrations cannot manufacture this relation.
const nearestRoleAncestor = new WeakMap<object, (role: PropertyKey) => object | undefined>();
type Entry<T> = {
  readonly node: Element | null;
  readonly ordinal: number;
  readonly below: (ancestor: object) => boolean;
  readonly read: Lease<T>;
  readonly surface?: () => Element | null;
  lifetime?: AbortController;
};
type Listener<Roles> = (parts: readonly Lease<Roles[keyof Roles]>[]) => void;
/** What one participant knows of the domain while its view is not attached. */
type Seen<Roles> = {
  /** The time at which it entered the domain. */
  readonly since: number;
  readonly parts: Map<keyof Roles, readonly Lease<Roles[keyof Roles]>[]>;
};

export class PartDomain<Roles> {
  readonly #members = new Map<keyof Roles, Set<Entry<Roles[keyof Roles]>>>();
  readonly #listeners = new Map<keyof Roles, Set<Listener<Roles>>>();
  readonly #trees = new Map<Node, () => void>();
  #pending = false;
  readonly #entries = new WeakMap<object, Entry<Roles[keyof Roles]>>();
  readonly #changes = new Set<() => void>();
  readonly #providedKeys: readonly unknown[];
  /** Counts the arrivals and departures, and holds the last one of each role. */
  #time = 0;
  readonly #changedAt = new Map<keyof Roles, number>();
  #resumed?: Seen<Roles>;

  constructor(providedKeys: readonly unknown[] = []) {
    this.#providedKeys = [...providedKeys];
  }

  provides(key: unknown): boolean {
    return this.#providedKeys.includes(key);
  }
  watchMembers(refresh: () => void) {
    this.#changes.add(refresh);
    this.#observe();
    return () => {
      this.#changes.delete(refresh);
      this.#observe();
    };
  }
  resolveMember(lease: unknown) {
    const entry = this.#entries.get(lease as object);
    if (!entry) return;
    return { node: entry.node, target: entry.surface ? entry.surface() : entry.node };
  }

  // Reveal is scoped to the closest logical surface of the same role, not
  // simply a physically nested node or any ancestor anywhere in the domain.
  resolveOwnedTarget(
    role: keyof Roles,
    owner: object,
    member: unknown,
    surface: Element
  ): { target: Element; current: () => boolean } | undefined {
    if (typeof member !== 'function') return;
    const ownerEntry = this.#entries.get(owner);
    const entry = this.#entries.get(member);
    if (!ownerEntry || !entry) return;
    const { node } = entry;
    const nearest = nearestRoleAncestor.get(member);
    if (!node || !nearest) return;
    const live = () =>
      this.#entries.get(owner) === ownerEntry &&
      this.#entries.get(member) === entry &&
      nearestRoleAncestor.get(member) === nearest &&
      ownerEntry.node === surface &&
      surface.isConnected &&
      node.isConnected &&
      nearest(role) === owner;
    const read = () => (entry.surface ? entry.surface() : entry.node);
    if (!live()) return;
    const target = read();
    if (!target || !live()) return;
    return { target, current: () => live() && read() === target && live() };
  }

  #ordered<K extends keyof Roles>(role: K) {
    const members = this.#members.get(role);
    return members ? this.#orderedEntries(members, members.size) : [];
  }

  #orderedEntries(members: Iterable<Entry<Roles[keyof Roles]>>, size: number) {
    if (!size) return [];
    if (size === 1) {
      const only = members[Symbol.iterator]().next().value!;
      return only.node === null || only.node.isConnected ? [only] : [];
    }
    const parts: Entry<Roles[keyof Roles]>[] = [];
    const trees = new Map<Node, Entry<Roles[keyof Roles]>[]>();
    for (const entry of members) {
      if (entry.node && !entry.node.isConnected) continue;
      parts.push(entry);
      if (entry.node === null) continue;
      const tree = entry.node.getRootNode();
      const group = trees.get(tree);
      if (group) group.push(entry);
      else trees.set(tree, [entry]);
    }
    // 无实体的成员保留注册位置，只在实体位置之间应用宿主顺序。
    let index = 0;
    for (const entries of trees.values()) {
      entries.sort((a, b) => {
        const pos = a.node!.compareDocumentPosition(b.node!);
        return pos & Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : pos & Node.DOCUMENT_POSITION_PRECEDING
            ? 1
            : 0;
      });
      for (const entry of entries) {
        while (parts[index]!.node === null) index++;
        parts[index++] = entry;
      }
    }
    return parts;
  }

  partsOf<K extends keyof Roles>(role: K): readonly Lease<Roles[K]>[] {
    return this.#ordered(role).map((e) => e.read as Lease<Roles[K]>);
  }
  partsOfRoles<K extends keyof Roles, L extends keyof Roles>(
    role: K,
    additional: L
  ): readonly Lease<Roles[K | L]>[] {
    if ((role as keyof Roles) === additional)
      throw new TypeError('Expected distinct anatomy roles.');
    // Reconstitute the domain's registration order before applying physical
    // DOM order. Concatenating each role's sorted projection loses interleaving.
    const members = [
      ...(this.#members.get(role) ?? []),
      ...(this.#members.get(additional) ?? []),
    ].sort((a, b) => a.ordinal - b.ordinal);
    return this.#orderedEntries(members, members.length).map(
      (entry) => entry.read as Lease<Roles[K | L]>
    );
  }
  // Lease identity is per attachment. Recheck connectivity synchronously so
  // detach/reattach works even before a MutationObserver has delivered.
  hasLiveLease(lease: object): boolean {
    const entry = this.#entries.get(lease);
    return !!entry && (entry.node === null || entry.node.isConnected);
  }
  nearestAncestorOf<K extends keyof Roles>(member: object, role: K): Lease<Roles[K]> | undefined {
    if (!this.hasLiveLease(member)) return;
    const ancestor = nearestRoleAncestor.get(member)?.(role);
    if (!ancestor || !this.hasLiveLease(ancestor)) return;
    return this.#entries.get(ancestor)?.read as Lease<Roles[K]> | undefined;
  }
  descendantsOf<K extends keyof Roles>(ancestor: object, role: K): readonly Lease<Roles[K]>[] {
    if (!this.hasLiveLease(ancestor)) return [];
    const descendants: Lease<Roles[K]>[] = [];
    for (const child of this.#ordered(role)) {
      if (child.below(ancestor)) descendants.push(child.read as Lease<Roles[K]>);
    }
    return descendants;
  }
  surfaceEntriesOf<K extends keyof Roles>(role: K) {
    return this.#ordered(role).flatMap((entry) => {
      if (entry.node === null) return [];
      const surface = entry.surface ? entry.surface() : entry.node;
      if (!(surface instanceof HTMLElement && surface.isConnected)) return [];
      return [
        {
          read: entry.read as Lease<Roles[K]>,
          surface,
          signal: (entry.lifetime ??= new AbortController()).signal,
        },
      ];
    });
  }
  surfacesOf<K extends keyof Roles>(role: K) {
    return this.surfaceEntriesOf(role).map((entry) => entry.surface);
  }
  get time(): number {
    return this.#time;
  }
  #moved(role: keyof Roles) {
    this.#changedAt.set(role, ++this.#time);
    this.#changed();
  }
  #changed = () => {
    if (this.#pending) return;
    this.#pending = true;
    queueMicrotask(() => {
      this.#pending = false;
      this.#observe();
      for (const refresh of this.#changes) refresh();
      for (const [role, listeners] of this.#listeners) {
        const next = this.partsOf(role);
        for (const check of [...listeners]) if (listeners.has(check)) check(next);
      }
    });
  };
  #observe() {
    const trees = new Set<Node>();
    for (const role of this.#changes.size ? this.#members.keys() : this.#listeners.keys()) {
      for (const { node } of this.#members.get(role) ?? []) {
        if (node === null) continue;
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
    node: Element | null,
    read: Lease<Roles[K]>,
    surface?: () => Element | null,
    below: (ancestor: object) => boolean = () => false
  ) {
    let group = this.#members.get(role);
    if (!group) this.#members.set(role, (group = new Set()));
    const entry: Entry<Roles[K]> = { node, read, surface, below, ordinal: this.#time };
    group.add(entry);
    this.#entries.set(read, entry);
    this.#moved(role);
    return () => {
      if (!group.delete(entry)) return;
      if (this.#entries.get(read) === entry) this.#entries.delete(read);
      if (!group.size) this.#members.delete(role);
      // 实体会话随本次注册同步退役，成员顺序仍按微任务批量通知。
      entry.lifetime?.abort();
      this.#moved(role);
    };
  }
  /**
   * Runs the subscriptions of a view that attaches. They also report what changed between the
   * entry of the participant and now: a framework can attach the children first, or show the view
   * later.
   */
  resume<T>(seen: Seen<Roles>, subscribe: () => T): T {
    this.#resumed = seen;
    try {
      return subscribe();
    } finally {
      this.#resumed = undefined;
    }
  }
  subscribe<K extends keyof Roles>(role: K, callback: (parts: readonly Lease<Roles[K]>[]) => void) {
    const seen = this.#resumed;
    const last = seen?.parts.get(role) as readonly Lease<Roles[K]>[] | undefined;
    const missed = !!last || (!!seen && (this.#changedAt.get(role) ?? 0) > seen.since);
    let previous = last ?? (missed ? [] : this.partsOf(role));
    if (missed) this.#changed();
    seen?.parts.set(role, previous);
    const check: Listener<Roles> = (projection) => {
      const next = projection as readonly Lease<Roles[K]>[];
      if (previous.length === next.length && next.every((r, i) => r === previous[i])) return;
      previous = next;
      seen?.parts.set(role, next);
      callback(next);
    };
    let listeners = this.#listeners.get(role);
    if (!listeners) this.#listeners.set(role, (listeners = new Set()));
    listeners.add(check);
    this.#observe();
    return () => {
      if (!listeners.delete(check)) return;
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
    this.#enter(this.#parent?.domain);
    this.#install?.();
    for (const rebind of this.#children) rebind();
  };
  #read?: Lease<Roles[K]>;
  #seen?: Seen<Roles>;
  #generation = 0;
  get viewGeneration() {
    return this.#generation;
  }
  #install?: () => void;
  #leave?: () => void;

  constructor(
    role: K,
    root: boolean,
    onDisposed: () => Error = () => new Error('This component handle has been released.'),
    providedKeys?: readonly unknown[]
  ) {
    this.#role = role;
    this.#onDisposed = onDisposed;
    if (root) this.#enter(new PartDomain(providedKeys));
  }
  #enter(domain: PartDomain<Roles> | undefined) {
    this.#domain = domain;
    this.#seen = domain && { since: domain.time, parts: new Map() };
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
    this.#enter(domain);
    this.#install?.();
    for (const rebind of this.#children) rebind();
  }
  resolveOwnedTarget(member: unknown, surface: Element) {
    const domain = this.#domain;
    const owner = this.#read;
    if (!domain || !owner) return;
    return domain.resolveOwnedTarget(this.#role, owner, member, surface);
  }
  nearestAncestorOf<R extends keyof Roles>(member: object, role: R) {
    return this.#domain?.nearestAncestorOf(member, role);
  }
  descendantsOf<R extends keyof Roles>(ancestor: object, role: R) {
    return this.#domain?.descendantsOf(ancestor, role) ?? [];
  }
  partsOf<R extends keyof Roles>(role: R) {
    if (!this.#domain) throw new Error(`Missing anatomy root for ${String(this.#role)}.`);
    return this.#domain.partsOf(role);
  }
  partsOfRoles<R extends keyof Roles, S extends keyof Roles>(role: R, additional: S) {
    if (!this.#domain) throw new Error(`Missing anatomy root for ${String(this.#role)}.`);
    return this.#domain.partsOfRoles(role, additional);
  }
  indexOfSelf() {
    const parts = this.partsOf(this.#role);
    return this.#read ? parts.indexOf(this.#read) : -1;
  }
  idOfSelf(): string {
    if (!this.#domain) throw new Error(`Missing anatomy root for ${String(this.#role)}.`);
    return this.#read && this.#domain.hasLiveLease(this.#read) ? this.#id : '';
  }
  attach(
    node: Element | null,
    signal: AbortSignal,
    surface: Roles[K],
    subscribe?: (domain: PartDomain<Roles>) => readonly (() => void)[],
    target?: () => Element | null
  ) {
    if (signal.aborted) return;
    this.#leave?.();
    const generation = ++this.#generation;
    if (this.#parent) this.#parent.#children.add(this.#rebind);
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
      nearestRoleAncestor.set(read, (role) => {
        for (let parent = this.#parent; parent; parent = parent.#parent) {
          // A closer unmounted participant still owns this logical branch;
          // its absence of a lease must not transfer authority outward.
          if (parent.#role === role) return parent.#read;
        }
        return undefined;
      });
      const leave = domain.join(this.#role, node, read, target, (ancestor) => {
        for (let parent = this.#parent; parent; parent = parent.#parent) {
          if (parent.#read === ancestor) return true;
        }
        return false;
      });
      const stops = (subscribe && domain.resume(this.#seen!, () => subscribe(domain))) ?? [];
      this.#leave = () => {
        live = undefined;
        nearestRoleAncestor.delete(read);
        this.#read = this.#leave = undefined;
        for (const stop of stops) stop();
        leave();
      };
    };
    this.#install = install;
    // The parent may have joined a domain between bind and attach, after children attached.
    if (this.#parent && this.#domain !== this.#parent.domain) this.#rebind();
    else install();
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
