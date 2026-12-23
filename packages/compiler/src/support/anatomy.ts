import type { TableCoordinates } from '@proto.ui/core/authoring';
import {
  computeTableCellCoordinates,
  matchOrderedPrefix,
  stepOrderedIndex,
} from '@proto.ui/core/internal';
import {
  PartDomain,
  PartParticipant as BasePartParticipant,
  type Lease,
} from '@proto.ui/module-anatomy/web';
import { DisposedInstanceError } from './actions.ts';

export { PartDomain };

export class PartParticipant<Roles, K extends keyof Roles> extends BasePartParticipant<Roles, K> {
  constructor(role: K, root: boolean) {
    super(role, root, () => new DisposedInstanceError());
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

export function computeTableCell<Row, Cell>(
  rows: readonly Lease<Row>[],
  cells: readonly Lease<Cell>[],
  readRowId: (cell: Cell) => string,
  readRowSpan: ((cell: Cell) => number) | undefined,
  readColumnSpan: ((cell: Cell) => number) | undefined,
  cellIndex: number
): TableCoordinates {
  const rowInputs = rows.map((row) => ({ id: readPartId(row) }));
  const cellInputs = cells.map((cell) => {
    const surface = cell();
    return {
      rowId: readRowId(surface),
      rowSpan: readRowSpan ? readRowSpan(surface) : 1,
      columnSpan: readColumnSpan ? readColumnSpan(surface) : 1,
    };
  });
  return computeTableCellCoordinates(rowInputs, cellInputs, cellIndex);
}

type PartRelationDomainLike = {
  subscribe(role: string, callback: () => void): () => void;
};

type PartKeyOwnerEntry = {
  readonly element: Element;
  readonly readKey: () => string;
  readonly fallbackId: string;
  ownedId?: string;
};

const partKeyOwnersByDomain = new WeakMap<object, Map<string, Set<PartKeyOwnerEntry>>>();
const partKeyChangeListeners = new WeakMap<object, Set<() => void>>();
let nextFallbackAccessiblePartId = 1;

function notifyPartKeyOwners(domain: object): void {
  for (const listener of [...(partKeyChangeListeners.get(domain) ?? [])]) listener();
}

function partOwnerElementId(entry: PartKeyOwnerEntry): string {
  if (!entry.element.id) {
    const id = entry.fallbackId;
    entry.element.id = id;
    entry.ownedId = id;
  }
  return entry.element.id;
}

function readAttributeTokens(element: Element, attribute: string): string[] {
  return (element.getAttribute(attribute) ?? '').split(/\s+/).filter((token) => token.length > 0);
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
      readonly kind: 'id';
      readonly attribute: string;
      readonly targetId: string;
      readonly mode: 'replace' | 'append';
    };

type OwnAccessiblePart = {
  readonly family: string;
  readonly role: string;
  readonly participant: { idOfSelf(): string };
};

export function createAccessiblePartRelations() {
  let ownKey: string | undefined;
  let facts: readonly AccessiblePartRelationFact[] = [];
  let root: Element | undefined;
  let own: OwnAccessiblePart | undefined;
  const domainsByFamily = new Map<string, PartRelationDomainLike>();
  let ownRegistration:
    | { domain: PartRelationDomainLike; role: string; entry: PartKeyOwnerEntry }
    | undefined;
  let roleSubs: (() => void)[] = [];
  let roleSubsKey = '';
  const projected = new Map<string, { host: string[]; owned: string[]; value: string | null }>();

  /** Writes the tokens of the facts. The host's own tokens stay, or return when `owned` is empty. */
  const project = (el: Element, attribute: string, owned: string[], replace: boolean) => {
    const prev = projected.get(attribute);
    if (!owned.length && !prev) return;
    // A value that this controller did not write is the host's, apart from its own tokens in it.
    const host =
      prev && el.getAttribute(attribute) === prev.value
        ? prev.host
        : readAttributeTokens(el, attribute).filter(
            (token) => !prev?.owned.includes(token) || prev.host.includes(token)
          );
    const tokens = replace && owned.length ? owned : [...new Set([...host, ...owned])];
    const value = tokens.length ? tokens.join(' ') : null;
    if (value === null) el.removeAttribute(attribute);
    else if (el.getAttribute(attribute) !== value) el.setAttribute(attribute, value);
    if (owned.length) projected.set(attribute, { host, owned, value });
    else projected.delete(attribute);
  };

  const update = () => {
    const el = root;
    if (!el) return;
    const attributes = new Set<string>([
      ...projected.keys(),
      ...facts.map((fact) => fact.attribute),
    ]);
    for (const attribute of attributes) {
      const matching = facts.filter((fact) => fact.attribute === attribute);
      let desired: string[] = [];
      let replace = false;
      for (const fact of matching) {
        let tokens: string[] = [];
        if (fact.kind === 'id') {
          if (fact.targetId) {
            tokens = fact.targetId.split(/\s+/).filter((token) => token.length > 0);
          }
        } else if (fact.targetKey) {
          const domain = domainsByFamily.get(fact.family);
          const owners = domain
            ? [...(partKeyOwnersByDomain.get(domain)?.get(fact.role) ?? [])]
            : [];
          const matches = new Map<Element, PartKeyOwnerEntry>();
          for (const owner of owners) {
            if (owner.readKey() === fact.targetKey && owner.element.isConnected)
              matches.set(owner.element, owner);
          }
          if (matches.size === 1) {
            const target = [...matches.values()][0]!;
            tokens = [partOwnerElementId(target)];
          }
        }
        if (fact.mode === 'replace') {
          replace = true;
          desired = tokens;
        } else if (!replace) {
          desired = [...new Set([...desired, ...tokens])];
        }
      }
      project(el, attribute, desired, replace);
    }
  };

  const refreshRoleSubscriptions = () => {
    if (!root) return;
    const pairs = new Map<string, { domain: PartRelationDomainLike; role: string }>();
    for (const fact of facts) {
      if (fact.kind !== 'part') continue;
      const domain = domainsByFamily.get(fact.family);
      if (domain) pairs.set(`${fact.family}\u0000${fact.role}`, { domain, role: fact.role });
    }
    const key = [...pairs.keys()].sort().join('\n');
    if (key === roleSubsKey) return;
    for (const stop of roleSubs) stop();
    roleSubs = [];
    roleSubsKey = key;
    for (const pair of [...pairs.values()].sort((a, b) => a.role.localeCompare(b.role))) {
      roleSubs.push(pair.domain.subscribe(pair.role, update));
      let listeners = partKeyChangeListeners.get(pair.domain);
      if (!listeners) partKeyChangeListeners.set(pair.domain, (listeners = new Set()));
      const onKeyChange = () => update();
      listeners.add(onKeyChange);
      roleSubs.push(() => listeners.delete(onKeyChange));
    }
  };

  /** Drops the own key and id, and stops following the parts that the facts name. */
  const leave = () => {
    for (const stop of roleSubs.splice(0)) stop();
    roleSubsKey = '';
    if (!ownRegistration) return;
    const { domain, role, entry } = ownRegistration;
    partKeyOwnersByDomain.get(domain)?.get(role)?.delete(entry);
    if (entry.ownedId && entry.element.id === entry.ownedId) entry.element.removeAttribute('id');
    ownRegistration = undefined;
    notifyPartKeyOwners(domain);
  };

  /** Publishes the own key in its family's domain and follows the parts that the facts name. */
  const enter = () => {
    const domain = own && domainsByFamily.get(own.family);
    if (root && own && domain) {
      const entry: PartKeyOwnerEntry = {
        element: root,
        readKey: () => ownKey ?? '',
        fallbackId: own.participant.idOfSelf() || `pui-a11y-part-${nextFallbackAccessiblePartId++}`,
      };
      let byRole = partKeyOwnersByDomain.get(domain);
      if (!byRole) partKeyOwnersByDomain.set(domain, (byRole = new Map()));
      let owners = byRole.get(own.role);
      if (!owners) byRole.set(own.role, (owners = new Set()));
      owners.add(entry);
      ownRegistration = { domain, role: own.role, entry };
    }
    refreshRoleSubscriptions();
    update();
    if (ownRegistration) notifyPartKeyOwners(ownRegistration.domain);
  };

  const cleanup = () => {
    leave();
    if (root) {
      for (const attribute of [...projected.keys()]) project(root, attribute, [], false);
    }
    root = undefined;
    own = undefined;
  };

  return {
    sync(nextOwnKey: string | undefined, nextFacts: readonly AccessiblePartRelationFact[]): void {
      ownKey = nextOwnKey;
      facts = nextFacts;
      refreshRoleSubscriptions();
      update();
      if (ownRegistration) notifyPartKeyOwners(ownRegistration.domain);
    },
    /**
     * Follows a family's domain while the component's own part is in it. A host can bind the
     * domain before or after the view attaches, so the part's participant calls this, not the view.
     */
    join(family: string, domain: PartRelationDomainLike): () => void {
      leave();
      domainsByFamily.set(family, domain);
      enter();
      return () => {
        if (domainsByFamily.get(family) !== domain) return;
        leave();
        domainsByFamily.delete(family);
        enter();
      };
    },
    attach(nextOwn: OwnAccessiblePart | undefined, element: Element, signal: AbortSignal): void {
      if (signal.aborted) return;
      cleanup();
      root = element;
      own = nextOwn;
      enter();
      signal.addEventListener('abort', cleanup, { once: true });
    },
  };
}
