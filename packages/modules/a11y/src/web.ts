import {
  createA11ySemanticObjectRef,
  isA11ySemanticObjectRef,
  type A11ySemanticObjectRef,
  type A11ySemanticObjectSnapshot,
} from '@proto.ui/core';

import type { A11yProjector } from './caps';
import { ownGeneratedId, retainGeneratedId, type GeneratedIdLease } from './generated-id';
import {
  ARIA_RELATION_ATTRS,
  applyScalarAttributes,
  hasProjectedHeadingLevel,
  projectedScalarAttributes,
  readTokens,
  setOptionalAttr,
  tokenListValue,
  type ScalarAttributes,
} from './web-attributes';

export { applyWebA11ySnapshot, clearWebA11ySnapshot } from './web-attributes';

type RelationProjection = {
  target: HTMLElement;
  attr: string;
  append: boolean;
  tokens: readonly string[];
  // Preserve authored string serialization; undefined denotes a structured relation.
  value?: string;
};

type RelationOwnership = {
  baseline: Set<string>;
  projections: Set<RelationProjection>;
  // undefined invalidates restoration after a host rewrite; null is an owned removal.
  projectedValue: string | null | undefined;
};

type ScalarOwnership = {
  baseline: string | null;
  // undefined invalidates restoration after a host rewrite; null is an owned removal.
  projectedValue: string | null | undefined;
  counts: Map<string | undefined, number>;
  // Generated identities affected by this shared id contribution, never host baseline data.
  affectedIdRefs?: Set<A11ySemanticObjectRef>;
};

type IdReservation = {
  id: string;
  objectRef: A11ySemanticObjectRef;
  count: number;
};

type WebProjectorRecord = {
  getTarget: () => HTMLElement | null;
  target: HTMLElement | null;
  targetDocument: Document | null;
  snapshot: A11ySemanticObjectSnapshot | null;
  objectRef: A11ySemanticObjectRef | null;
  reservedId: string | null;
  reservedDocument: Document | null;
  ownedIdTarget: HTMLElement | null;
  generatedIdLease: GeneratedIdLease | null;
  observedDocument: Document | null;
  lastTargetId: string | null;
  dependencyRefs: Set<A11ySemanticObjectRef>;
  projections: Map<string, RelationProjection>;
  relationClearRevision: number;
  relationReconcileRevision: number;
  updateRevision: number;
  // Released before record.target changes, including an A -> null -> A transition.
  scalarAttributes: ScalarAttributes;
  detached: boolean;
  disposed: boolean;
};

export type WebA11yProjectionRegistry = {
  createProjector(
    getTarget: () => HTMLElement | null,
    subscribeTargetChange?: (listener: () => void) => () => void
  ): A11yProjector;
};

export function createWebA11yProjectionRegistry(
  options: { idPrefix?: string } = {}
): WebA11yProjectionRegistry {
  const idPrefix = options.idPrefix?.trim().replace(/\s+/g, '-') || 'pui-a11y';
  const dependentSourcesByRef = new Map<A11ySemanticObjectRef, Set<WebProjectorRecord>>();
  const recordsByRef = new Map<A11ySemanticObjectRef, Set<WebProjectorRecord>>();
  // Remember physical bindings weakly, including idless relationship sources.
  const projectedTargets = new WeakSet<Element>();
  const reservedIdsByDocument = new Map<Document, Map<string, IdReservation>>();
  // Current shared choice; older cap leases can retain a different ID until disposal.
  const reservedIdsByRef = new Map<A11ySemanticObjectRef, Map<Document, IdReservation>>();
  const scalarAttributeRefs = new WeakMap<HTMLElement, Map<string, ScalarOwnership>>();
  const relationOwnerships = new WeakMap<HTMLElement, Map<string, RelationOwnership>>();
  const pendingIdWrites = new WeakMap<HTMLElement, string | null>();
  const logicalIdentities = new Map<
    A11ySemanticObjectRef,
    { projectors: number; supersededId?: string | null }
  >();
  const releaseLogicalIdentity = (ref: A11ySemanticObjectRef | null) => {
    if (ref === null) return;
    const identity = logicalIdentities.get(ref);
    if (identity && --identity.projectors === 0) logicalIdentities.delete(ref);
  };
  const documentObservers = new Map<
    Document,
    { observer: MutationObserver; records: Set<WebProjectorRecord> }
  >();
  const rememberIdWrite = (target: HTMLElement) => {
    if (target.isConnected && documentObservers.has(target.ownerDocument)) {
      pendingIdWrites.set(target, target.getAttribute('id'));
    } else pendingIdWrites.delete(target);
  };

  const rememberProjectedTarget = (target: HTMLElement): void => {
    for (let current: Element | null = target; current; ) {
      projectedTargets.add(current);
      // The document observer sees an adopted Shadow host, not its internals.
      const root = current.getRootNode();
      current = root.nodeType === 11 && 'host' in root ? (root as ShadowRoot).host : null;
    }
  };

  const touchesIdentity = (node: Node): boolean => {
    if (node.nodeType !== 1) return false;
    const element = node as Element;
    if (projectedTargets.has(element) || element.hasAttribute('id')) return true;
    if (!element.firstElementChild) return false;
    const descendants = element.ownerDocument.createTreeWalker(element, 1);
    for (let current = descendants.nextNode(); current; current = descendants.nextNode()) {
      const child = current as Element;
      if (projectedTargets.has(child) || child.hasAttribute('id')) return true;
    }
    return false;
  };

  const unobserve = (record: WebProjectorRecord) => {
    const document = record.observedDocument;
    if (!document) return;
    record.observedDocument = null;
    const entry = documentObservers.get(document)!;
    entry.records.delete(record);
    if (entry.records.size) return;
    entry.observer.disconnect();
    documentObservers.delete(document);
  };

  const observe = (record: WebProjectorRecord) => {
    if (record.snapshot?.viewEpoch === undefined && !record.dependencyRefs.size) {
      unobserve(record);
      return;
    }
    const document = record.target?.ownerDocument;
    if (!document || record.observedDocument === document) return;
    unobserve(record);
    let entry = documentObservers.get(document);
    if (!entry) {
      const records = new Set<WebProjectorRecord>();
      const Observer = document.defaultView?.MutationObserver ?? globalThis.MutationObserver;
      if (!Observer) return;
      const observer = new Observer((mutations) => {
        let reconcile = false;
        const ownedWrites = new Map<HTMLElement, string | null>();
        for (const mutation of mutations) {
          if (mutation.type === 'childList') {
            if (!reconcile)
              reconcile = [...mutation.addedNodes, ...mutation.removedNodes].some(touchesIdentity);
            continue;
          }
          if (mutation.type !== 'attributes' || mutation.attributeName !== 'id') continue;
          reconcile = true;
          const target = mutation.target as HTMLElement;
          if (!pendingIdWrites.has(target)) continue;
          ownedWrites.set(target, pendingIdWrites.get(target)!);
          pendingIdWrites.delete(target);
        }
        const refs = new Set<A11ySemanticObjectRef>();
        const observed = [...records];
        for (const owner of observed) {
          if (owner.snapshot?.viewEpoch === undefined || owner.disposed || owner.detached) continue;
          // Host ID writes and duplicate IDs outside the relationship are
          // host facts, not protocol State changes. Recheck before the next paint.
          if (
            reconcileIdentityChange(owner, ownedWrites) ||
            owner.target?.ownerDocument !== document
          )
            reconcile = true;
          if (owner.objectRef) refs.add(owner.objectRef);
        }
        if (!reconcile) return;
        // Plain direct relations observe on behalf of their currently referenced targets.
        for (const source of observed) {
          if (source.observedDocument !== document) continue;
          for (const ref of [...source.dependencyRefs]) {
            if (refs.has(ref)) continue;
            refs.add(ref);
            for (const target of [...(recordsByRef.get(ref) ?? [])]) {
              if (
                target.snapshot?.viewEpoch === undefined &&
                !target.detached &&
                target.target?.ownerDocument === document
              )
                reconcileIdentityChange(target, ownedWrites);
            }
          }
        }
        reconcileDependents(refs);
      });
      observer.observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['id'],
      });
      entry = { observer, records };
      documentObservers.set(document, entry);
    }
    entry.records.add(record);
    record.observedDocument = document;
  };

  const releaseScalarAttribute = (record: WebProjectorRecord, attr: string) => {
    const target = record.target;
    if (!target) return;
    const byAttribute = scalarAttributeRefs.get(target);
    if (!byAttribute) return;
    const ownership = byAttribute.get(attr);
    if (!ownership) return;
    const value = record.scalarAttributes.get(attr);
    const count = ownership.counts.get(value);
    if (!count || !record.scalarAttributes.delete(attr)) return;
    if (count === 1) ownership.counts.delete(value);
    else ownership.counts.set(value, count - 1);
    const current = target.getAttribute(attr);
    if (current !== ownership.projectedValue) {
      // A host rewrite supersedes the baseline; cleanup must not replay over it.
      ownership.baseline = current;
      ownership.projectedValue = undefined;
    } else if (count === 1 && current === (value ?? null)) {
      // Other owners may still contribute different values; keep the latest
      // remaining contribution and restore the host baseline only after all
      // owners are gone (C-A11Y-0001-P).
      const remaining = [...ownership.counts.keys()];
      const next =
        remaining.length > 0 ? (remaining[remaining.length - 1] ?? null) : ownership.baseline;
      if (next !== current) {
        if (next === null) target.removeAttribute(attr);
        else target.setAttribute(attr, next);
        if (attr === 'id') rememberIdWrite(target);
      }
      ownership.projectedValue = next;
    }
    if (ownership.counts.size === 0) byAttribute.delete(attr);
    if (byAttribute.size === 0) scalarAttributeRefs.delete(target);
  };

  const releaseScalarAttributes = (record: WebProjectorRecord, removeOwned = true) => {
    if (!removeOwned) return;
    const affectedIdRefs =
      record.scalarAttributes.has('id') && record.target
        ? scalarAttributeRefs.get(record.target)?.get('id')?.affectedIdRefs
        : undefined;
    for (const attr of record.scalarAttributes.keys()) releaseScalarAttribute(record, attr);
    return affectedIdRefs;
  };

  const canRetainScalarAttributes = (
    record: WebProjectorRecord,
    target: HTMLElement,
    attributes: ScalarAttributes
  ): boolean => {
    if (
      !attributes.size ||
      attributes.size !== record.scalarAttributes.size ||
      attributes.has('id')
    )
      return false;
    const owners = scalarAttributeRefs.get(target);
    for (const [attr, value] of attributes) {
      const owner = owners?.get(attr);
      if (
        !record.scalarAttributes.has(attr) ||
        record.scalarAttributes.get(attr) !== value ||
        owner?.counts.size !== 1 ||
        owner.counts.get(value) !== 1 ||
        owner.projectedValue !== (value ?? null) ||
        target.getAttribute(attr) !== owner.projectedValue
      )
        return false;
    }
    return true;
  };

  const acquireScalarAttributes = (
    record: WebProjectorRecord,
    target: HTMLElement,
    snapshot: A11ySemanticObjectSnapshot,
    attributes: ScalarAttributes,
    affectedIdRefs?: Set<A11ySemanticObjectRef>
  ) => {
    const identity = logicalIdentities.get(snapshot.objectRef);
    if (snapshot.viewEpoch !== undefined && identity?.supersededId !== undefined) {
      if (identity.supersededId === snapshot.id) attributes.delete('id');
      else delete identity.supersededId;
    }
    // An explicit id takes over the physical target's generated ownership, not a host baseline.
    if (attributes.has('id')) {
      const reservation = reservedIdsByDocument.get(target.ownerDocument)?.get(target.id);
      const owners = reservation && recordsByRef.get(reservation.objectRef);
      if (owners) {
        for (const owner of owners) {
          if (owner.ownedIdTarget !== target) continue;
          if (owner !== record && owner.objectRef) {
            (affectedIdRefs ??= new Set()).add(owner.objectRef);
          }
          releaseOwnedId(owner);
        }
      }
    }
    let byAttribute = scalarAttributeRefs.get(target);
    for (const [attr, value] of attributes) {
      if (!byAttribute) {
        byAttribute = new Map();
        scalarAttributeRefs.set(target, byAttribute);
      }
      const current = target.getAttribute(attr);
      let ownership = byAttribute.get(attr);
      if (!ownership) {
        ownership = { baseline: current, projectedValue: current, counts: new Map() };
        byAttribute.set(attr, ownership);
      } else if (current !== ownership.projectedValue) ownership.baseline = current;
      ownership.counts.set(value, (ownership.counts.get(value) ?? 0) + 1);
      ownership.projectedValue = value ?? null;
      if (affectedIdRefs && attr === 'id') {
        if (!ownership.affectedIdRefs) ownership.affectedIdRefs = affectedIdRefs;
        else if (ownership.affectedIdRefs !== affectedIdRefs) {
          for (const ref of affectedIdRefs) ownership.affectedIdRefs.add(ref);
        }
      }
    }
    record.scalarAttributes = attributes;
    return attributes;
  };

  let nextId = 1;

  const unindex = (record: WebProjectorRecord) => {
    if (record.objectRef === null) return;
    const indexed = recordsByRef.get(record.objectRef);
    if (!indexed) return;
    indexed.delete(record);
    if (indexed.size === 0) recordsByRef.delete(record.objectRef);
  };

  const releaseOwnedId = (record: WebProjectorRecord) => {
    const target = record.ownedIdTarget;
    const lease = record.generatedIdLease;
    record.ownedIdTarget = null;
    record.generatedIdLease = null;
    const before = target?.getAttribute('id');
    lease?.dispose();
    if (target && target.getAttribute('id') !== before) rememberIdWrite(target);
  };

  const releaseReservation = (record: WebProjectorRecord) => {
    releaseOwnedId(record);
    const { objectRef, reservedDocument, reservedId } = record;
    if (
      objectRef !== null &&
      reservedDocument !== null &&
      reservedId !== null &&
      reservedId !== ''
    ) {
      const documentReservations = reservedIdsByDocument.get(reservedDocument);
      const reservation = documentReservations?.get(reservedId);
      if (reservation?.objectRef === objectRef && --reservation.count === 0) {
        documentReservations!.delete(reservedId);
        if (documentReservations!.size === 0) reservedIdsByDocument.delete(reservedDocument);
        const refReservations = reservedIdsByRef.get(objectRef);
        if (refReservations?.get(reservedDocument) === reservation) {
          refReservations.delete(reservedDocument);
          if (refReservations.size === 0) reservedIdsByRef.delete(objectRef);
        }
      }
    }
    record.reservedDocument = null;
    record.reservedId = null;
  };

  const clearProjection = (record: WebProjectorRecord, key: string) => {
    const projection = record.projections.get(key);
    if (!projection) return;
    const { target, attr } = projection;
    // Each recorded projection keeps its shared attribute ledger alive.
    const byAttribute = relationOwnerships.get(target)!;
    const ownership = byAttribute.get(attr)!;
    const currentValue = target.getAttribute(attr);
    const canRestore = currentValue === ownership.projectedValue;
    ownership.projections.delete(projection);
    record.projections.delete(key);
    if (ownership.projections.size === 0) {
      byAttribute.delete(attr);
      if (byAttribute.size === 0) relationOwnerships.delete(target);
    }
    if (canRestore) {
      const visible = [...ownership.baseline];
      let value: string | undefined;
      for (const owner of ownership.projections) {
        if (!owner.append) {
          visible.length = 0;
          value = owner.value;
        } else value = undefined;
        visible.push(...owner.tokens);
      }
      // A native clearance can synchronously publish a newer snapshot while
      // this relation is temporarily absent, even when its refs are unchanged.
      const previousRevision = record.relationClearRevision;
      const revision = previousRevision !== 0 ? previousRevision : 1;
      record.relationClearRevision = revision;
      try {
        writeRelationAttribute(ownership, target, attr, value ?? tokenListValue(visible));
        return record.relationClearRevision !== revision;
      } finally {
        if (previousRevision === 0) record.relationClearRevision = 0;
      }
    } else {
      // A host rewrite supersedes the recorded projection, so the complete
      // current token list is host-authoritative: rebaseline from it instead of
      // replaying ownership from the stale baseline. This preserves a host-kept
      // token even when it is textually equal to the released contribution.
      rebaseRelationOwnership(ownership, readTokens(currentValue));
      ownership.projectedValue = undefined;
    }
  };

  const clearProjections = (record: WebProjectorRecord) => {
    for (const key of [...record.projections.keys()]) clearProjection(record, key);
  };

  const removeDependencies = (record: WebProjectorRecord) => {
    const previous = record.dependencyRefs;
    for (const ref of previous) {
      const sources = dependentSourcesByRef.get(ref);
      if (!sources) continue;
      sources.delete(record);
      if (sources.size === 0) dependentSourcesByRef.delete(ref);
    }
    record.dependencyRefs = new Set();
    return previous;
  };

  const updateDependencies = (record: WebProjectorRecord, snapshot: A11ySemanticObjectSnapshot) => {
    const previous = removeDependencies(record);
    for (const [key] of ARIA_RELATION_ATTRS) {
      const relation = snapshot.relations[key];
      if (!Array.isArray(relation)) continue;
      for (const ref of relation) {
        if (!isA11ySemanticObjectRef(ref) || record.dependencyRefs.has(ref)) continue;
        record.dependencyRefs.add(ref);
        const sources = dependentSourcesByRef.get(ref) ?? new Set<WebProjectorRecord>();
        if (!sources.size && !previous.has(ref)) {
          // A plain view may have renamed its reserved ID while nobody observed it.
          for (const target of [...(recordsByRef.get(ref) ?? [])]) {
            if (
              target.reservedId &&
              target.snapshot?.viewEpoch === undefined &&
              !target.detached &&
              target.target?.ownerDocument === record.target?.ownerDocument
            )
              reconcileIdentityChange(target, pendingIdWrites);
          }
        }
        sources.add(record);
        dependentSourcesByRef.set(ref, sources);
      }
    }
  };

  const structuredRelationsChanged = (
    previous: A11ySemanticObjectSnapshot | null,
    next: A11ySemanticObjectSnapshot
  ) => {
    if (
      previous?.viewEpoch !== next.viewEpoch ||
      previous?.partRelationships !== next.partRelationships
    )
      return true;
    for (const [key] of ARIA_RELATION_ATTRS) {
      const previousRelation = previous?.relations[key];
      const nextRelation = next.relations[key];
      const previousIsStructured = Array.isArray(previousRelation);
      const nextIsStructured = Array.isArray(nextRelation);
      if (previousIsStructured !== nextIsStructured) return true;
      if (!previousIsStructured || !nextIsStructured) continue;
      if (previousRelation.length !== nextRelation.length) return true;
      if (previousRelation.some((ref, index) => ref !== nextRelation[index])) return true;
      if (
        (previous?.relationModes?.[key] ?? 'replace') !== (next.relationModes?.[key] ?? 'replace')
      ) {
        return true;
      }
    }
    return false;
  };

  const idIsAvailable = (
    document: Document,
    id: string,
    target: HTMLElement,
    objectRef: A11ySemanticObjectRef
  ) => {
    const reservation = reservedIdsByDocument.get(document)?.get(id);
    if (reservation && reservation.objectRef !== objectRef) return false;
    // Use the ID selector index for simple IDs. Keep the exact comparison and
    // scan arbitrary authored IDs without CSS serialization.
    const selector = /^[a-zA-Z_][\w-]*$/.test(id) ? `#${id}` : '[id]';
    const hasCollision = (scope: ParentNode) => {
      for (const element of scope.querySelectorAll<HTMLElement>(selector)) {
        if (element.id === id && element !== target) return true;
      }
      return false;
    };
    if (hasCollision(document)) return false;
    const root = target.getRootNode?.();
    if (root && root !== document && 'querySelectorAll' in root) {
      if (root.nodeType === 1 && root !== target && (root as Element).id === id) return false;
      if (hasCollision(root as ParentNode)) return false;
    }
    return true;
  };

  const reserveId = (record: WebProjectorRecord, id: string) => {
    const { objectRef, target } = record;
    if (objectRef === null || target === null) return;
    const document = target.ownerDocument;
    const documentReservations = reservedIdsByDocument.get(document) ?? new Map();
    const reservation = documentReservations.get(id) ?? { id, objectRef, count: 0 };
    reservation.count += 1;
    documentReservations.set(id, reservation);
    reservedIdsByDocument.set(document, documentReservations);
    const refReservations = reservedIdsByRef.get(objectRef) ?? new Map();
    refReservations.set(document, reservation);
    reservedIdsByRef.set(objectRef, refReservations);
    record.reservedDocument = document;
    record.reservedId = id;
    record.lastTargetId = id;
    if (!record.generatedIdLease) {
      record.generatedIdLease = retainGeneratedId(target, id);
      if (record.generatedIdLease) record.ownedIdTarget = target;
    }
  };

  const writeGeneratedId = (record: WebProjectorRecord, target: HTMLElement, id: string) => {
    if (record.generatedIdLease) releaseOwnedId(record);
    const baseline = target.getAttribute('id');
    const objectRef = record.objectRef;
    const lease = ownGeneratedId(target, id, baseline);
    // Host reactions can retire or replace the source while its ID is written.
    // A retired record must never publish a receipt after its disposal completed.
    if (
      record.disposed ||
      record.detached ||
      record.target !== target ||
      record.objectRef !== objectRef
    ) {
      lease.dispose();
      return false;
    }
    record.generatedIdLease = lease;
    record.ownedIdTarget = target;
    rememberIdWrite(target);
    return true;
  };

  const ensureTargetId = (record: WebProjectorRecord): string | null => {
    const { target, objectRef } = record;
    if (target === null || objectRef === null) return null;
    const document = target.ownerDocument;
    if (record.reservedDocument && record.reservedDocument !== document) {
      releaseReservation(record);
    }
    if (record.reservedId === null || record.reservedId === '') {
      const reservation = reservedIdsByRef.get(objectRef)?.get(document);
      if (reservation) {
        reservation.count += 1;
        record.reservedDocument = document;
        record.reservedId = reservation.id;
      }
    }

    if (record.reservedId !== null && record.reservedId !== '') {
      if (target.id && target.id !== record.reservedId) return null;
      if (!idIsAvailable(document, record.reservedId, target, objectRef)) return null;
      if (!target.id) {
        if (!writeGeneratedId(record, target, record.reservedId)) return null;
      } else if (!record.generatedIdLease) {
        record.generatedIdLease = retainGeneratedId(target, record.reservedId);
        if (record.generatedIdLease) record.ownedIdTarget = target;
      }
      const refReservations = reservedIdsByRef.get(objectRef);
      if (refReservations?.get(document)?.id !== record.reservedId) {
        const current = refReservations ?? new Map();
        current.set(document, reservedIdsByDocument.get(document)!.get(record.reservedId)!);
        reservedIdsByRef.set(objectRef, current);
      }
      record.lastTargetId = record.reservedId;
      return record.reservedId;
    }

    if (target.id) {
      if (!idIsAvailable(document, target.id, target, objectRef)) return null;
      reserveId(record, target.id);
      return target.id;
    }

    let candidate = `${idPrefix}-${nextId++}`;
    while (!idIsAvailable(document, candidate, target, objectRef)) {
      candidate = `${idPrefix}-${nextId++}`;
    }
    if (!writeGeneratedId(record, target, candidate)) return null;
    reserveId(record, candidate);
    return candidate;
  };

  const resolveTargets = (
    source: WebProjectorRecord,
    refs: readonly A11ySemanticObjectRef[],
    key: string
  ): readonly string[] | null => {
    if (!source.target || refs.length === 0) return null;
    const leases =
      source.snapshot?.partRelationships?.filter((part) => part.relation === key) ?? [];
    if (
      leases.length &&
      (leases.length !== refs.length ||
        leases.some(
          (lease, index) =>
            lease.source !== source.objectRef ||
            lease.sourceEpoch !== source.snapshot?.viewEpoch ||
            lease.target !== refs[index]
        ))
    )
      return null;
    if (
      leases.some(
        (lease, index) =>
          lease.self !== undefined &&
          (lease.self !== true ||
            !lease.group ||
            index !== leases.length - 1 ||
            lease.target !== source.objectRef ||
            lease.targetEpoch !== lease.sourceEpoch ||
            lease.targetRole !== lease.sourceRole ||
            lease.key !== null)
      )
    )
      return null;
    const grouped = leases.some((lease) => lease.group);
    if (grouped && (leases.some((lease) => !lease.group) || new Set(refs).size !== refs.length))
      return null;
    const resolvedGroup: {
      ref: A11ySemanticObjectRef;
      record: WebProjectorRecord;
      element: HTMLElement;
      id: string;
      targetEpoch: number | null;
    }[] = [];
    const ids: string[] = [];
    const seen = new Set<A11ySemanticObjectRef>();
    for (const [index, ref] of refs.entries()) {
      const lease = leases[index];
      if (seen.has(ref)) continue;
      seen.add(ref);
      // Keep the bound snapshot and visit it fully; host reads can reenter.
      let candidate: WebProjectorRecord | undefined;
      let matches = 0;
      for (const record of [...(recordsByRef.get(ref) ?? [])]) {
        if (
          record.target?.ownerDocument === source.target?.ownerDocument &&
          (!lease || (lease.target === ref && lease.targetEpoch === record.snapshot?.viewEpoch))
        ) {
          candidate = record;
          matches++;
        }
      }
      if (matches !== 1) return null;
      const element = candidate!.target!;
      if (grouped && !element.isConnected) return null;
      const id = ensureTargetId(candidate!);
      if (id === null || id === '') return null;
      ids.push(id);
      if (grouped)
        resolvedGroup.push({
          ref,
          record: candidate!,
          element,
          id,
          targetEpoch: lease!.targetEpoch,
        });
    }
    // A later generated-ID callback can remove a previously resolved physical
    // binding before its Adapter lifecycle notification is delivered. Validate
    // every current group member again rather than publishing a partial/stale list.
    if (
      grouped &&
      resolvedGroup.some(({ ref, record, element, id, targetEpoch }) => {
        const matching = [...(recordsByRef.get(ref) ?? [])].filter(
          (entry) =>
            entry.target?.ownerDocument === source.target?.ownerDocument &&
            entry.snapshot?.viewEpoch === targetEpoch
        );
        return (
          matching.length !== 1 ||
          matching[0] !== record ||
          record.target !== element ||
          !element.isConnected ||
          element.id !== id
        );
      })
    )
      return null;
    return ids;
  };

  const applyRelationProjection = (
    record: WebProjectorRecord,
    key: string,
    attr: string,
    append: boolean,
    tokens: readonly string[] | null,
    value?: string,
    isCurrent?: () => boolean
  ) => {
    const current = record.projections.get(key);
    if (
      current &&
      current.target === record.target &&
      current.append === append &&
      current.value === value &&
      tokens &&
      current.tokens.length === tokens.length &&
      current.tokens.every((token, index) => token === tokens[index])
    )
      return;
    const snapshot = record.snapshot;
    const superseded = clearProjection(record, key);
    if (
      superseded === true ||
      isCurrent?.() === false ||
      record.snapshot !== snapshot ||
      record.detached ||
      !record.target ||
      tokens === null ||
      (tokens.length === 0 && (value === undefined || append))
    )
      return;

    const target = record.target;
    const previousValue = target.getAttribute(attr);
    const previousTokens = readTokens(previousValue);
    let byAttribute = relationOwnerships.get(target);
    if (!byAttribute) {
      byAttribute = new Map();
      relationOwnerships.set(target, byAttribute);
    }
    let ownership = byAttribute.get(attr);
    if (!ownership) {
      ownership = {
        baseline: new Set(),
        projections: new Set(),
        projectedValue: undefined,
      };
      byAttribute.set(attr, ownership);
    }
    if (previousValue !== ownership.projectedValue) {
      // Another live owner's token is never a newly discovered host baseline.
      rebaseRelationOwnership(ownership, previousTokens);
    }
    const projection: RelationProjection = { target, attr, append, tokens, value };
    ownership.projections.add(projection);
    record.projections.set(key, projection);
    writeRelationAttribute(
      ownership,
      target,
      attr,
      (append ? undefined : value) ??
        tokenListValue(append ? [...previousTokens, ...tokens] : tokens)
    );
  };

  const reconcileSource = (record: WebProjectorRecord) => {
    const revision = ++record.relationReconcileRevision;
    const dependencyRefs = record.dependencyRefs;
    const current = () =>
      record.relationReconcileRevision === revision && record.dependencyRefs === dependencyRefs;
    const active = new Set<string>();
    if (record.target && record.snapshot) {
      for (const [key, attr] of ARIA_RELATION_ATTRS) {
        const relation = record.snapshot.relations[key];
        if (!Array.isArray(relation)) continue;
        active.add(key);
        const refs = relation.filter(isA11ySemanticObjectRef);
        const tokens = refs.length === relation.length ? resolveTargets(record, refs, key) : null;
        // A later ID assignment can retire or replace an already-resolved target. A
        // nested reconciliation can then invalidate this whole ordered group without
        // changing the source's dependency refs.
        if (!current()) return;
        applyRelationProjection(
          record,
          key,
          attr,
          record.snapshot.relationModes?.[key] === 'append',
          tokens,
          undefined,
          current
        );
        if (!current()) return;
      }
    }
    for (const [key, projection] of record.projections) {
      if (projection.value === undefined && !active.has(key)) {
        clearProjection(record, key);
        if (!current()) return;
      }
    }
  };

  const reconcileDependents = (
    refs: ReadonlySet<A11ySemanticObjectRef>,
    alreadyReconciled?: WebProjectorRecord
  ) => {
    const affected = new Set<WebProjectorRecord>();
    for (const ref of refs) {
      for (const source of dependentSourcesByRef.get(ref) ?? []) affected.add(source);
    }
    if (alreadyReconciled !== undefined) affected.delete(alreadyReconciled);
    for (const source of affected) reconcileSource(source);
  };

  const reconcileHostId = (record: WebProjectorRecord) => {
    const { target, objectRef, snapshot } = record;
    if (target === null || objectRef === null || snapshot === null) return;
    // An observed host write is not a new semantic declaration. Withdraw the
    // old lease before adopting the author value, without replaying cached scalars.
    for (const source of dependentSourcesByRef.get(objectRef) ?? []) {
      for (const [key, relation] of Object.entries(source.snapshot?.relations ?? {})) {
        if (Array.isArray(relation) && relation.includes(objectRef)) clearProjection(source, key);
      }
    }
    if (record.detached || record.target !== target || record.snapshot !== snapshot) return;
    if (snapshot.id !== undefined) {
      logicalIdentities.get(objectRef)!.supersededId = snapshot.id;
      if (record.scalarAttributes.has('id')) releaseScalarAttribute(record, 'id');
    }
    releaseReservation(record);
    const id = target.id || null;
    if (id && idIsAvailable(target.ownerDocument, id, target, objectRef)) reserveId(record, id);
    record.lastTargetId = id;
  };

  const reconcileIdentityChange = (
    record: WebProjectorRecord,
    ownedWrites: Pick<WeakMap<HTMLElement, string | null>, 'has' | 'get'>
  ): boolean => {
    const target = record.target;
    if (!target || (target.id || null) === record.lastTargetId) return false;
    const current = target.getAttribute('id');
    const scalar = scalarAttributeRefs.get(target)?.get('id');
    if (
      (ownedWrites.has(target) && ownedWrites.get(target) === current) ||
      (scalar && scalar.projectedValue === current)
    ) {
      record.lastTargetId = target.id || null;
    } else reconcileHostId(record);
    return true;
  };

  const update = (
    record: WebProjectorRecord,
    snapshot: A11ySemanticObjectSnapshot,
    forceStructured = false,
    reactivating = false
  ) => {
    if (record.disposed || record.detached) return;
    if (
      snapshot.viewEpoch !== undefined &&
      record.snapshot?.viewEpoch !== undefined &&
      snapshot.viewEpoch < record.snapshot.viewEpoch
    )
      return;
    const rev = ++record.updateRevision;
    const current = () => !record.disposed && !record.detached && record.updateRevision === rev;
    const replayClearedRelation = record.relationClearRevision !== 0;
    if (replayClearedRelation) record.relationClearRevision++;
    const nextTarget = record.getTarget();
    const nextDocument = nextTarget?.ownerDocument ?? record.targetDocument;
    const targetChanged = nextTarget !== record.target;
    const documentChanged = nextDocument !== record.targetDocument;
    const refChanged = snapshot.objectRef !== record.objectRef;
    const previousSnapshot = record.snapshot;
    const previousRef = record.objectRef;
    const bindingReplaced = targetChanged || documentChanged || refChanged;
    // State can project again before MutationObserver delivery. Classify the
    // current identity before replaying scalars or selecting a reservation.
    const identityChanged =
      !refChanged &&
      !reactivating &&
      snapshot.viewEpoch !== undefined &&
      reconcileIdentityChange(record, pendingIdWrites);
    if (!current()) return;
    const previousTargetId = record.lastTargetId;
    const structuredChanged =
      forceStructured ||
      bindingReplaced ||
      identityChanged ||
      structuredRelationsChanged(previousSnapshot, snapshot);

    const nextScalars = nextTarget ? projectedScalarAttributes(snapshot, false) : undefined;
    // A same-view notification need not withdraw and rewrite equal, exclusively
    // owned scalars. Identity changes, shared owners and host rewrites still
    // go through the complete release/acquire path.
    const retainScalars =
      !bindingReplaced &&
      !forceStructured &&
      !reactivating &&
      !identityChanged &&
      snapshot.viewEpoch === previousSnapshot?.viewEpoch &&
      nextTarget &&
      nextScalars &&
      canRetainScalarAttributes(record, nextTarget, nextScalars);
    const releasedIdRefs = retainScalars ? undefined : releaseScalarAttributes(record);
    if (!current()) return;
    if (bindingReplaced) {
      unobserve(record);
      clearProjections(record);
      if (!current()) return;
      unindex(record);
      releaseOwnedId(record);
      if (!current()) return;
      if (documentChanged || refChanged) releaseReservation(record);
    } else {
      for (const key of [...record.projections.keys()]) {
        if (
          !Array.isArray(snapshot.relations[key]) &&
          (clearProjection(record, key) === true || !current())
        )
          return;
      }
    }
    if (!current()) return;

    if (refChanged) {
      releaseLogicalIdentity(record.objectRef);
      const identity = logicalIdentities.get(snapshot.objectRef) ?? { projectors: 0 };
      identity.projectors += 1;
      logicalIdentities.set(snapshot.objectRef, identity);
    }
    record.target = nextTarget;
    record.targetDocument = nextDocument;
    record.snapshot = snapshot;
    record.objectRef = snapshot.objectRef;
    if (
      (bindingReplaced || reactivating) &&
      snapshot.viewEpoch !== undefined &&
      snapshot.id !== undefined &&
      nextTarget?.id &&
      nextTarget.id !== snapshot.id
    ) {
      // A materialized view's authored identity is not ours to overwrite with
      // a setup declaration or a cached declaration from the previous view.
      logicalIdentities.get(snapshot.objectRef)!.supersededId = snapshot.id;
    }
    if (structuredChanged) updateDependencies(record, snapshot);
    if (nextTarget && nextScalars) {
      if (bindingReplaced || forceStructured || reactivating) rememberProjectedTarget(nextTarget);
      const indexed = recordsByRef.get(snapshot.objectRef) ?? new Set<WebProjectorRecord>();
      indexed.add(record);
      recordsByRef.set(snapshot.objectRef, indexed);
      if (!retainScalars) {
        const attributes = acquireScalarAttributes(
          record,
          nextTarget,
          snapshot,
          nextScalars,
          bindingReplaced ? undefined : releasedIdRefs
        );
        applyScalarAttributes(nextTarget, attributes);
        if (attributes.has('id')) rememberIdWrite(nextTarget);
        if (!current()) return;
      }
      // Transfer a retained logical reservation before the Module retires the
      // previous view projector. Reciprocal peers may still be publishing their
      // new epoch snapshots, so their IDREF lookup cannot own this handoff.
      if (
        (bindingReplaced || reactivating) &&
        snapshot.viewEpoch !== undefined &&
        reservedIdsByRef.get(snapshot.objectRef)?.has(nextDocument!)
      ) {
        ensureTargetId(record);
        if (!current()) return;
      }
      observe(record);
      for (const [key, attr] of ARIA_RELATION_ATTRS) {
        if (!Object.hasOwn(snapshot.relations, key)) continue;
        const relation = snapshot.relations[key];
        if (Array.isArray(relation)) continue;
        const value = typeof relation === 'string' ? relation : '';
        applyRelationProjection(
          record,
          key,
          attr,
          snapshot.relationModes?.[key] === 'append',
          readTokens(value),
          value
        );
        if (!current()) return;
      }
    }

    const currentTargetId = nextTarget?.id || null;
    if (
      !targetChanged &&
      !reactivating &&
      record.reservedId !== null &&
      record.reservedId !== '' &&
      nextTarget !== null &&
      currentTargetId !== previousTargetId &&
      currentTargetId !== record.reservedId
    ) {
      // Release only after a live id transition within the same binding.
      releaseReservation(record);
      if (
        currentTargetId &&
        idIsAvailable(nextTarget.ownerDocument, currentTargetId, nextTarget, snapshot.objectRef)
      ) {
        // A confirmed live host-ID change selects the new ID without revoking other leases.
        reserveId(record, currentTargetId);
      }
    }
    const bindingChanged =
      forceStructured ||
      bindingReplaced ||
      identityChanged ||
      currentTargetId !== previousTargetId ||
      previousSnapshot?.viewEpoch !== snapshot.viewEpoch;
    record.lastTargetId = currentTargetId;
    const reconcileRelations = structuredChanged || replayClearedRelation;
    if (reconcileRelations) {
      reconcileSource(record);
      if (!current()) return;
    }
    const currentIdRefs =
      record.scalarAttributes.has('id') && nextTarget
        ? scalarAttributeRefs.get(nextTarget)?.get('id')?.affectedIdRefs
        : undefined;
    if (bindingChanged || releasedIdRefs || currentIdRefs) {
      const affectedRefs = new Set<A11ySemanticObjectRef>(releasedIdRefs);
      if (currentIdRefs && currentIdRefs !== releasedIdRefs) {
        for (const ref of currentIdRefs) affectedRefs.add(ref);
      }
      if (previousRef !== null) affectedRefs.add(previousRef);
      affectedRefs.add(snapshot.objectRef);
      reconcileDependents(affectedRefs, reconcileRelations ? record : undefined);
    }
  };

  const registry: WebA11yProjectionRegistry = {
    createProjector(getTarget, subscribeTargetChange) {
      const controlLabelSources = new Set<() => void>();
      const record: WebProjectorRecord = {
        getTarget,
        target: null,
        targetDocument: null,
        snapshot: null,
        objectRef: null,
        reservedId: null,
        reservedDocument: null,
        ownedIdTarget: null,
        generatedIdLease: null,
        observedDocument: null,
        lastTargetId: null,
        scalarAttributes: new Map(),
        dependencyRefs: new Set(),
        projections: new Map(),
        relationClearRevision: 0,
        relationReconcileRevision: 0,
        updateRevision: 0,
        detached: false,
        disposed: false,
      };
      const onTargetChange = () => {
        if (record.snapshot !== null) update(record, record.snapshot);
      };
      let unsubscribe = subscribeTargetChange?.(onTargetChange);
      let needsReplay = false;
      const detach = (removeOwned = false) => {
        if (record.disposed || record.detached) return;
        record.updateRevision++;
        if (record.snapshot?.viewEpoch !== undefined) {
          reconcileIdentityChange(record, pendingIdWrites);
        }
        const affectedRef = record.objectRef;
        unobserve(record);
        const releasedIdRefs = releaseScalarAttributes(record, removeOwned);
        record.detached = true;
        unsubscribe?.();
        unsubscribe = undefined;
        clearProjections(record);
        removeDependencies(record);
        unindex(record);
        releaseOwnedId(record);
        for (const dispose of [...controlLabelSources]) dispose();
        record.lastTargetId = record.target?.id || null;
        if (affectedRef !== null || releasedIdRefs !== undefined) {
          const affectedRefs = new Set(releasedIdRefs);
          if (affectedRef !== null) affectedRefs.add(affectedRef);
          reconcileDependents(affectedRefs);
        }
      };
      const projector: A11yProjector = (snapshot) => {
        if (record.detached) return;
        const replay = needsReplay;
        needsReplay = false;
        update(record, snapshot, replay, replay);
        if (unsubscribe === undefined && !record.detached)
          unsubscribe = subscribeTargetChange?.(onTargetChange);
      };
      projector.detach = detach;
      projector.isBound = () => !record.disposed && !record.detached && record.target !== null;
      projector.acquireControlLabelSource = (semanticRef, view) => {
        const owner = record.target;
        const Element = owner?.ownerDocument.defaultView?.HTMLElement;
        if (!Element || !(view.identity instanceof Element)) return null;
        const label = view.identity as HTMLElement;
        const current = () =>
          !record.disposed &&
          !record.detached &&
          record.target === owner &&
          record.getTarget() === owner &&
          owner!.isConnected &&
          label.isConnected &&
          label.ownerDocument === owner!.ownerDocument &&
          label.getRootNode() === view.scope &&
          owner!.getRootNode() === view.scope;
        if (!current()) return null;

        // Reuse an exact local semantic binding before considering a foreign
        // source. An ambiguous identity must never be hidden behind an alias.
        const localRecords = () =>
          [...(recordsByRef.get(semanticRef as A11ySemanticObjectRef) ?? [])].filter(
            (candidate) =>
              !candidate.disposed &&
              !candidate.detached &&
              candidate.target?.ownerDocument === owner!.ownerDocument
          );
        const candidates = localRecords();
        if (candidates.length) {
          if (
            candidates.length !== 1 ||
            candidates[0]!.target !== label ||
            !isA11ySemanticObjectRef(semanticRef)
          )
            return null;
          let active = true;
          return {
            objectRef: semanticRef,
            isActive: () => {
              const bindings = localRecords();
              return active && current() && bindings.length === 1 && bindings[0]!.target === label;
            },
            dispose() {
              active = false;
            },
          };
        }

        // The foreign implementation retains its logical subject. This lease
        // only binds that subject's current physical Label into the target's
        // own projection registry, without copying text or importing a runtime.
        let active = true;
        const objectRef = createA11ySemanticObjectRef();
        const source = registry.createProjector(() => (active && current() ? label : null));
        try {
          source({ objectRef, states: {}, actions: {}, relations: {} });
        } catch (error) {
          active = false;
          try {
            source.dispose?.();
          } catch {
            // Preserve the original source acquisition failure.
          }
          throw error;
        }
        const dispose = () => {
          if (!active) return;
          active = false;
          controlLabelSources.delete(dispose);
          source.dispose?.();
        };
        controlLabelSources.add(dispose);
        return {
          objectRef,
          isActive: () => active && current() && source.isBound?.() === true,
          dispose,
        };
      };
      projector.hasAuthoredName = () => {
        const target = record.target;
        if (!target) return true;
        const scalar = scalarAttributeRefs.get(target)?.get('aria-label');
        const currentName = target.getAttribute('aria-label');
        const authoredName =
          scalar && currentName === scalar.projectedValue ? scalar.baseline : currentName;
        if (authoredName?.trim()) return true;
        const relation = relationOwnerships.get(target)?.get('aria-labelledby');
        const currentRelation = target.getAttribute('aria-labelledby');
        if (relation && currentRelation === relation.projectedValue)
          return relation.baseline.size > 0;
        return !!currentRelation?.trim();
      };
      projector.reactivate = () => {
        if (record.disposed || !record.detached) return;
        record.detached = false;
        // Resume only after the Module supplies its current snapshot, never a stale cache.
        needsReplay = true;
      };
      projector.clearHeadingLevel = () => {
        if (record.snapshot !== null && hasProjectedHeadingLevel(record.snapshot)) {
          releaseScalarAttribute(record, 'aria-level');
          // Target notifications may replay only the still-valid cached projection.
          record.snapshot = { ...record.snapshot, level: undefined };
        }
      };
      projector.dispose = () => {
        if (record.disposed) return;
        record.updateRevision++;
        const releasedIdRefs = record.detached ? releaseScalarAttributes(record, true) : undefined;
        if (!record.detached) detach(true);
        record.disposed = true;
        releaseLogicalIdentity(record.objectRef);
        releaseReservation(record);
        record.snapshot = null;
        record.target = null;
        record.targetDocument = null;
        record.lastTargetId = null;
        record.objectRef = null;
        if (releasedIdRefs) reconcileDependents(releasedIdRefs);
      };
      return projector;
    },
  };
  return registry;
}

let defaultWebA11yProjectionRegistry: WebA11yProjectionRegistry | null = null;

function getDefaultWebA11yProjectionRegistry(): WebA11yProjectionRegistry {
  return (defaultWebA11yProjectionRegistry ??= createWebA11yProjectionRegistry());
}

export function createWebA11yProjector(
  target: HTMLElement | (() => HTMLElement | null),
  subscribeTargetChange?: (listener: () => void) => () => void,
  registry: WebA11yProjectionRegistry = getDefaultWebA11yProjectionRegistry()
): A11yProjector {
  const getTarget = typeof target === 'function' ? target : () => target;
  return registry.createProjector(getTarget, subscribeTargetChange);
}

function rebaseRelationOwnership(ownership: RelationOwnership, tokens: readonly string[]): void {
  const projected = new Set([...ownership.projections].flatMap((projection) => projection.tokens));
  ownership.baseline = new Set(
    tokens.filter((token) => !projected.has(token) || ownership.baseline.has(token))
  );
}

function writeRelationAttribute(
  ownership: RelationOwnership,
  target: HTMLElement,
  attr: string,
  value: string
): void {
  // A synchronous attribute callback can replace the projection or author its
  // own value. Publish the expected write before that callback runs.
  ownership.projectedValue = value !== '' ? value : null;
  setOptionalAttr(target, attr, value);
}
