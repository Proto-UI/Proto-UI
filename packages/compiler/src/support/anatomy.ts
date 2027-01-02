import type { PartRequestResult, TableCoordinates } from '@proto.ui/core/authoring';
import {
  computeTableCellCoordinates,
  tableValidityFromParts,
  matchOrderedPrefix,
  stepOrderedIndex,
} from '@proto.ui/core/internal';
import {
  PartDomain,
  PartParticipant as BasePartParticipant,
  type Lease,
} from '@proto.ui/module-anatomy/web';
import {
  DisposedInstanceError,
  observeCallback,
  type ActionDispatch,
  type ActionResult,
  rethrowAsync,
} from './actions.ts';

export function requestPart<P, T extends boolean | number | string>(
  current: () => boolean,
  lease: Lease<P>,
  invoke: (target: P) => ActionDispatch<T>,
  reply: (result: PartRequestResult<T>) => ActionDispatch<void>
) {
  const read = () => {
    try {
      return lease();
    } catch (error) {
      if (error instanceof DisposedInstanceError) return undefined;
      throw error;
    }
  };
  const deliver = (result: PartRequestResult<T>) => {
    if (current()) observeCallback(reply(result));
  };
  if (!current()) return;
  const target = read();
  if (target === undefined) return queueMicrotask(() => deliver({ kind: 'invalid' }));
  const finish = (out: ActionResult<T>) => {
    if (out.status === 'failed' || out.status === 'effect-failed') return observeCallback(out);
    if (!current()) return;
    if (out.status === 'disposed' || read() !== target) return deliver({ kind: 'cancelled' });
    if (!('value' in out)) throw new TypeError('Missing part request result.');
    deliver({ kind: 'ok', value: out.value });
  };
  const out = invoke(target);
  if (out.status === 'queued') void out.completion.then(finish).catch(rethrowAsync);
  else queueMicrotask(() => finish(out));
}

export { PartDomain, type Lease };
export type PartScope<Roles> = BasePartParticipant<Roles, keyof Roles>;

export class PartParticipant<Roles, K extends keyof Roles> extends BasePartParticipant<Roles, K> {
  constructor(role: K, root: boolean, providedKeys?: readonly unknown[]) {
    super(role, root, () => new DisposedInstanceError(), providedKeys);
  }
}

export function readPartId<T>(lease: Lease<T>): string {
  lease();
  return lease.id;
}

export function indexOfPartId<T>(parts: readonly Lease<T>[], targetId: string): number {
  for (let i = 0; i < parts.length; i++) {
    if (readPartId(parts[i]!) === targetId) return i;
  }
  return -1;
}

export function stepOrderedParts<T>(
  parts: readonly Lease<T>[],
  fromIndex: number,
  delta: number,
  wrap = false
): number {
  return stepOrderedIndex(parts.length, fromIndex, delta, wrap);
}

export function matchOrderedPartsPrefix<T>(
  parts: readonly Lease<T>[],
  readLabel: (surface: T) => string,
  query: string,
  fromIndex = 0
): number {
  return matchOrderedPrefix(parts.length, (i) => readLabel(parts[i]!()), query, fromIndex);
}

export function filterPartsInState<T>(
  parts: readonly T[],
  read: (part: T) => string,
  values: readonly string[]
): T[] {
  const wanted = new Set(values);
  return parts.filter((part) => wanted.has(read(part)));
}

export function computeTableCell<Row, Cell>(
  rows: readonly Lease<Row>[],
  cells: readonly Lease<Cell>[],
  readRowId: (cell: Cell) => string,
  readRowSpan: ((cell: Cell) => number) | undefined,
  readColumnSpan: ((cell: Cell) => number) | undefined,
  cellIndex: number,
  primaryCells?: readonly Lease<Cell>[]
): TableCoordinates {
  let selectedIndex = cellIndex;
  if (primaryCells !== undefined) {
    const selected = primaryCells[cellIndex];
    if (!Number.isInteger(cellIndex) || cellIndex < 0 || selected === undefined)
      throw new RangeError(`[Authoring] table cell index out of bounds: ${cellIndex}`);
    selectedIndex = cells.indexOf(selected);
    if (selectedIndex < 0)
      throw new RangeError(`[Authoring] table cell index out of bounds: ${cellIndex}`);
  }
  const rowInputs = rows.map((row) => ({ id: readPartId(row) }));
  const cellInputs = cells.map((cell) => {
    const surface = cell();
    return {
      rowId: readRowId(surface),
      rowSpan: readRowSpan ? readRowSpan(surface) : 1,
      columnSpan: readColumnSpan ? readColumnSpan(surface) : 1,
    };
  });
  return computeTableCellCoordinates(rowInputs, cellInputs, selectedIndex);
}

/** Root-only Table validity over the actual domain's attached leases. */
export function computeTableValidity<
  Roles extends {
    root: unknown;
    caption: unknown;
    row: unknown;
    headerCell: unknown;
    cell: unknown;
  },
>(
  part: PartParticipant<Roles, 'root'>,
  readKey: (header: Roles['headerCell']) => unknown,
  readKind: (header: Roles['headerCell']) => unknown,
  readHeaders: (cell: Roles['headerCell'] | Roles['cell']) => unknown,
  readRowSpan: (cell: Roles['headerCell'] | Roles['cell']) => unknown,
  readColumnSpan: (cell: Roles['headerCell'] | Roles['cell']) => unknown
): boolean {
  const roots = part.partsOf('root');
  if (roots.length !== 1 || part.indexOfSelf() !== 0) return false;
  const headers = new Map<Lease<Roles['headerCell'] | Roles['cell']>, Roles['headerCell']>(
    part.partsOf('headerCell').map((member) => [member, member()])
  );
  return tableValidityFromParts<object>({
    root: roots[0]!,
    captions: part.partsOf('caption'),
    rows: part.partsOf('row'),
    cells: part.partsOfRoles('headerCell', 'cell').map((member) => {
      const value = member();
      const header = headers.get(member);
      return {
        ref: member,
        row: part.nearestAncestorOf(member, 'row') ?? null,
        kind: headers.has(member) ? 'headerCell' : 'cell',
        headerKey: header === undefined ? undefined : readKey(header),
        headerKind: header === undefined ? undefined : readKind(header),
        headers: readHeaders(value),
        rowSpan: readRowSpan(value),
        columnSpan: readColumnSpan(value),
      };
    }),
  });
}

type PartRelationDomainLike = {
  subscribe(role: string, callback: () => void): () => void;
};

type RelationTarget = { readonly element: Element; readonly generatedId: string };

/** The parts of one family domain that publish one key under one role, and who names them. */
class RelationSlot {
  readonly #owners = new Set<RelationTarget>();
  readonly #followers = new Set<() => void>();
  readonly #index: RelationIndex;
  readonly #name: string;
  readonly role: string;
  #refreshRevision = 0;
  /** The id of the one connected owner. Several owners, or none, resolve to nothing. */
  id: string | undefined;
  /** A grouped relationship also refuses another registered (even detached) logical owner. */
  groupId: string | undefined;

  constructor(index: RelationIndex, name: string, role: string) {
    this.#index = index;
    this.#name = name;
    this.role = role;
  }
  own(target: RelationTarget): void {
    this.#owners.add(target);
    this.refresh();
  }
  disown(target: RelationTarget): void {
    this.#owners.delete(target);
    this.refresh();
    this.#retire();
  }
  follow(follower: () => void): void {
    if (!this.#followers.size) this.#index.watch(this);
    this.#followers.add(follower);
    this.refresh();
  }
  unfollow(follower: () => void): void {
    this.#followers.delete(follower);
    if (!this.#followers.size) this.#index.unwatch(this);
    this.#retire();
  }
  /** Tells the followers, only when the id they hold is no longer right. */
  refresh(): void {
    const revision = ++this.#refreshRevision;
    if (!this.#followers.size) return;
    const id = this.#resolve();
    // Writing a host ID may synchronously re-key or register another owner.
    // A nested refresh has already resolved that newer registration.
    if (revision !== this.#refreshRevision) return;
    const groupId = this.#owners.size === 1 ? id : undefined;
    if (id === this.id && groupId === this.groupId) return;
    this.id = id;
    this.groupId = groupId;
    for (const follower of [...this.#followers]) follower();
  }
  /** A group may revalidate after a synchronous source-ID reaction, without writing IDs. */
  currentGroupId(): string | undefined {
    if (this.#owners.size !== 1) return undefined;
    const target = this.#connectedOwner();
    const id = target?.element.id;
    return id && id === this.groupId ? id : undefined;
  }
  #connectedOwner(): RelationTarget | undefined {
    let target: RelationTarget | undefined;
    for (const owner of this.#owners) {
      if (!owner.element.isConnected) continue;
      if (target) return undefined;
      target = owner;
    }
    return target;
  }
  #resolve(): string | undefined {
    const target = this.#connectedOwner();
    if (target && !target.element.id) {
      target.element.id = target.generatedId;
      // Direct host connectivity changes need not have published a domain
      // refresh yet. Never select a no-longer-unique or disconnected target.
      if (target !== this.#connectedOwner()) return undefined;
    }
    const id = target?.element.id;
    // White space separates the ids of a relation, so such an id names no element.
    return id && !/\s/.test(id) ? id : undefined;
  }
  #retire(): void {
    if (!this.#owners.size && !this.#followers.size) this.#index.slots.delete(this.#name);
  }
}

/** The relations of one family domain. A change reaches only the slot that it concerns. */
class RelationIndex {
  readonly slots = new Map<string, RelationSlot>();
  readonly #domain: PartRelationDomainLike;
  readonly #watched = new Map<string, { slots: Set<RelationSlot>; stop: () => void }>();

  constructor(domain: PartRelationDomainLike) {
    this.#domain = domain;
  }
  slot(role: string, key: string): RelationSlot {
    const name = `${role}\u0000${key}`;
    let slot = this.slots.get(name);
    if (!slot) this.slots.set(name, (slot = new RelationSlot(this, name, role)));
    return slot;
  }
  /** An owner can connect or disconnect while it keeps its key. The domain reports that. */
  watch(slot: RelationSlot): void {
    let watched = this.#watched.get(slot.role);
    if (!watched) {
      const slots = new Set<RelationSlot>();
      const stop = this.#domain.subscribe(slot.role, () => {
        for (const each of [...slots]) each.refresh();
      });
      this.#watched.set(slot.role, (watched = { slots, stop }));
    }
    watched.slots.add(slot);
  }
  unwatch(slot: RelationSlot): void {
    const watched = this.#watched.get(slot.role);
    if (!watched?.slots.delete(slot) || watched.slots.size) return;
    this.#watched.delete(slot.role);
    watched.stop();
  }
}

const relationIndexes = new WeakMap<PartRelationDomainLike, RelationIndex>();
let nextAccessiblePartId = 1;

function relationIndexOf(domain: PartRelationDomainLike): RelationIndex {
  let index = relationIndexes.get(domain);
  if (!index) relationIndexes.set(domain, (index = new RelationIndex(domain)));
  return index;
}

function splitTokens(value: string | null): string[] {
  return (value ?? '').split(/\s+/).filter((token) => token.length > 0);
}

export type AccessiblePartRelationFact =
  | {
      readonly kind: 'part';
      readonly family: string;
      readonly attribute: string;
      readonly role: string;
      readonly targetKey: string;
      readonly mode: 'replace' | 'append';
    }
  | {
      readonly kind: 'partGroup';
      readonly family: string;
      readonly attribute: string;
      readonly role: string;
      readonly targetKeys: readonly string[];
      readonly includeSelf?: true;
      readonly mode: 'append';
    }
  | {
      readonly kind: 'id';
      readonly attribute: string;
      readonly targetId: string;
      readonly mode: 'replace' | 'append';
    };

/**
 * The accessible key and the relations of one component. The component attaches it to the root
 * element that it creates itself, so an element never has two of them.
 */
export function createAccessiblePartRelations() {
  let ownKey: string | undefined;
  let facts: readonly AccessiblePartRelationFact[] = [];
  let own: { readonly family: string; readonly role: string } | undefined;
  let target: RelationTarget | undefined;
  let view: AbortSignal | undefined;
  let published: RelationSlot | undefined;
  let followed = new Set<RelationSlot>();
  let reconcileRevision = 0;
  let updateRevision = 0;
  let observer: MutationObserver | undefined;
  let observed = '';
  const generatedId = `pui-a11y-part-${nextAccessiblePartId++}`;
  const domains = new Map<string, PartRelationDomainLike>();
  /** `host` is the author's value, `owned` the tokens added to it, `value` the last one written. */
  const projected = new Map<string, { host: string | null; owned: string[]; value: string }>();

  const project = (el: Element, attribute: string, owned: string[], replace: boolean) => {
    const prev = projected.get(attribute);
    if (!owned.length && !prev) return;
    const current = el.getAttribute(attribute);
    let host = prev ? prev.host : current;
    if (prev && current !== prev.value) {
      // The author wrote the attribute. Tokens of this controller in it are not the author's.
      const mine = prev.owned.filter((token) => !splitTokens(prev.host).includes(token));
      const kept = splitTokens(current).filter((token) => !mine.includes(token));
      host = kept.length === splitTokens(current).length ? current : kept.join(' ') || null;
    }
    if (!owned.length) {
      projected.delete(attribute);
      if (host === null) el.removeAttribute(attribute);
      else if (host !== current) el.setAttribute(attribute, host);
      return;
    }
    const value = (replace ? owned : [...new Set([...splitTokens(host), ...owned])]).join(' ');
    projected.set(attribute, { host, owned, value });
    if (value !== current) el.setAttribute(attribute, value);
  };

  const slotOf = (fact: AccessiblePartRelationFact): RelationSlot | undefined => {
    const domain = fact.kind === 'part' && fact.targetKey ? domains.get(fact.family) : undefined;
    return domain && fact.kind === 'part'
      ? relationIndexOf(domain).slot(fact.role, fact.targetKey)
      : undefined;
  };

  const groupSlots = (
    fact: Extract<AccessiblePartRelationFact, { kind: 'partGroup' }>
  ): RelationSlot[] => {
    const keys = fact.targetKeys;
    const domain = domains.get(fact.family);
    if (!domain || keys.some((key) => !key) || new Set(keys).size !== keys.length) return [];
    const index = relationIndexOf(domain);
    return keys.map((key) => index.slot(fact.role, key));
  };
  const tokensOf = (fact: AccessiblePartRelationFact): string[] => {
    if (fact.kind !== 'partGroup') {
      return splitTokens(fact.kind === 'id' ? fact.targetId : (slotOf(fact)?.id ?? null));
    }
    const slots = groupSlots(fact);
    const ids = slots.map((slot) => slot.groupId);
    if (
      slots.length !== fact.targetKeys.length ||
      !ids.every((id): id is string => Boolean(id)) ||
      new Set(ids).size !== ids.length
    )
      return [];
    if (!fact.includeSelf) return ids;
    // The label group's self-reference is the source's existing view, not
    // a second relation owner or an author-supplied logical key.
    const bound = target,
      domain = domains.get(fact.family);
    if (!ids.length || !bound?.element.isConnected || !domain) return [];
    if (!bound.element.id) bound.element.id = bound.generatedId;
    const self = bound.element.id;
    if (
      target !== bound ||
      domains.get(fact.family) !== domain ||
      !bound.element.isConnected ||
      !self ||
      /\s/.test(self) ||
      ids.includes(self) ||
      slots.some((slot, index) => slot.currentGroupId() !== ids[index])
    )
      return [];
    return [...ids, self];
  };

  const update = () => {
    if (!target) return;
    const bound = target;
    const revision = ++updateRevision;
    for (const attribute of new Set([
      ...projected.keys(),
      ...facts.map((fact) => fact.attribute),
    ])) {
      let owned: string[] = [];
      let replace = false;
      for (const fact of facts) {
        if (fact.attribute !== attribute) continue;
        const tokens = tokensOf(fact);
        if (revision !== updateRevision || target !== bound) return;
        if (fact.mode === 'replace') {
          replace = true;
          owned = tokens;
        } else if (!replace) owned = [...new Set([...owned, ...tokens])];
      }
      project(bound.element, attribute, owned, replace);
      if (revision !== updateRevision || target !== bound) return;
    }
  };

  /** The author can change the id of the element, or an attribute that a relation writes. */
  const observe = () => {
    if (!target) return;
    const needsOwnId = own || facts.some((fact) => fact.kind === 'partGroup' && fact.includeSelf);
    const names = [
      ...new Set([...(needsOwnId ? ['id'] : []), ...facts.map((fact) => fact.attribute)]),
    ];
    if (names.join(' ') === observed) return;
    observed = names.join(' ');
    const Observer = target.element.ownerDocument.defaultView?.MutationObserver ?? MutationObserver;
    let corrections = 0;
    observer ??= new Observer(() => {
      // A script that always changes the attribute back wins. Without a limit, it and this
      // observer would run microtasks forever.
      if (corrections === 10) return;
      if (!corrections++) setTimeout(() => (corrections = 0));
      published?.refresh();
      update();
    });
    observer.observe(target.element, { attributes: true, attributeFilter: names });
  };

  /** Moves the own key and the followed slots to where the key, the facts and the domains say. */
  const reconcile = () => {
    const revision = ++reconcileRevision;
    const current = () => revision === reconcileRevision;
    const domain = target && own && ownKey ? domains.get(own.family) : undefined;
    const nextSlot = domain && relationIndexOf(domain).slot(own!.role, ownKey!);
    if (nextSlot !== published) {
      const previous = published;
      published = undefined;
      if (target) previous?.disown(target);
      if (!current()) return;
      published = nextSlot;
      if (target) nextSlot?.own(target);
      if (!current()) return;
    }
    const next = new Set<RelationSlot>();
    if (target)
      for (const fact of facts) {
        if (fact.kind === 'partGroup') {
          for (const slot of groupSlots(fact)) next.add(slot);
        } else {
          const slot = slotOf(fact);
          if (slot) next.add(slot);
        }
      }
    // Reflect actual subscribed slots before invoking callbacks. A nested
    // reconciliation can then take over without leaving an obsolete follower.
    for (const slot of next)
      if (!followed.has(slot)) {
        followed.add(slot);
        slot.follow(update);
        if (!current()) return;
      }
    for (const slot of [...followed])
      if (!next.has(slot)) {
        followed.delete(slot);
        slot.unfollow(update);
        if (!current()) return;
      }
    update();
    if (current()) observe();
  };

  const detach = () => {
    if (!target) return;
    reconcileRevision++;
    updateRevision++;
    const { element } = target;
    observer?.disconnect();
    observer = undefined;
    observed = '';
    published?.disown(target);
    published = undefined;
    for (const slot of followed) slot.unfollow(update);
    followed = new Set();
    target = own = view = undefined;
    for (const attribute of [...projected.keys()]) project(element, attribute, [], false);
    if (element.id === generatedId) element.removeAttribute('id');
  };

  return {
    sync(nextOwnKey: string | undefined, nextFacts: readonly AccessiblePartRelationFact[]): void {
      ownKey = nextOwnKey;
      facts = nextFacts.some((fact) => fact.kind === 'partGroup')
        ? nextFacts.map((fact) =>
            fact.kind === 'partGroup' ? { ...fact, targetKeys: [...fact.targetKeys] } : fact
          )
        : nextFacts;
      reconcile();
    },
    /**
     * Follows a family's domain while the component's own part is in it. A host can bind the
     * domain before or after the view attaches, so the part's participant calls this, not the view.
     */
    join(family: string, domain: PartRelationDomainLike): () => void {
      domains.set(family, domain);
      reconcile();
      return () => {
        if (domains.get(family) !== domain) return;
        domains.delete(family);
        reconcile();
      };
    },
    attach(
      nextOwn: { readonly family: string; readonly role: string } | undefined,
      element: Element,
      signal: AbortSignal
    ): void {
      if (signal.aborted) return;
      detach();
      target = { element, generatedId };
      own = nextOwn;
      view = signal;
      reconcile();
      signal.addEventListener('abort', () => view === signal && detach(), { once: true });
    },
  };
}
