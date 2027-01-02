import type {
  A11yPartRelationshipSnapshot,
  A11ySemanticObjectRef,
  AnatomyFamily,
} from '@proto.ui/core';

export type A11yPartRegistration = {
  family: AnatomyFamily;
  scope: unknown;
  role: string | null;
  key: string | null;
};

export type A11yPartRelationship = A11yPartRegistration & {
  relation: string;
  targetRole: string;
};

export type A11yPartGroupRelationship = Omit<A11yPartRelationship, 'key'> & {
  keys: readonly string[];
  includeSelf?: true;
};

export type A11yPartOwnerSnapshot = {
  epoch: number;
  available: boolean;
  parts: readonly A11yPartRegistration[];
  relationships: readonly (A11yPartRelationship | A11yPartGroupRelationship)[];
};

export type A11yPartDiagnostic = {
  relation: string;
  code: 'missing-source' | 'missing-key' | 'missing-target' | 'ambiguous-target' | 'duplicate-key';
};

type Resolution = {
  relationships: readonly A11yPartRelationshipSnapshot[];
  diagnostics: readonly A11yPartDiagnostic[];
};

type Owner = {
  ref: A11ySemanticObjectRef;
  input: A11yPartOwnerSnapshot;
  resolution: Resolution;
  notify: () => void;
};

type PartsByScope = Map<unknown, { owner: Owner; part: A11yPartRegistration }[]>;

export type A11yPartOwner = {
  update(snapshot: A11yPartOwnerSnapshot): void;
  getRelationships(): readonly A11yPartRelationshipSnapshot[];
  getDiagnostics(): readonly A11yPartDiagnostic[];
  dispose(): void;
};

const EMPTY_INPUT: A11yPartOwnerSnapshot = {
  epoch: 0,
  available: false,
  parts: [],
  relationships: [],
};
const EMPTY_RESOLUTION: Resolution = { relationships: [], diagnostics: [] };

function sameFields<T extends object>(a: T, b: T): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const left = a[key],
        right = b[key];
      return (
        left === right ||
        (key === 'keys' &&
          Array.isArray(left) &&
          Array.isArray(right) &&
          left.length === right.length &&
          left.every((entry, index) => entry === right[index]))
      );
    })
  );
}

function sameList<T extends object>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((entry, index) => sameFields(entry, b[index]!));
}

/** Instance-owned records. Anatomy supplies facts but never owns this relationship table. */
export function createA11yPartRelationshipRegistry() {
  const owners = new Map<A11ySemanticObjectRef, Owner>();
  let publishing = false;
  let changed = false;
  // Retain failed notifications across calls; resolution equality does not prove projection succeeded.
  const pending = new Set<Owner>();

  const resolve = (owner: Owner, partsByScope: PartsByScope): Resolution => {
    const diagnostics: A11yPartDiagnostic[] = [];
    const resolveOne = (declaration: A11yPartRelationship) => {
      const { family, scope, role, key, relation, targetRole } = declaration;
      const matches: Owner[] = [];
      const candidates = partsByScope.get(scope);
      if (candidates && role && key) {
        for (const { owner: target, part } of candidates) {
          if (
            part.family === family &&
            part.scope === scope &&
            part.role === targetRole &&
            part.key === key
          )
            matches.push(target);
        }
      }
      if (scope === null || scope === undefined || !role) {
        diagnostics.push({ relation, code: 'missing-source' });
      } else if (!key) {
        diagnostics.push({ relation, code: 'missing-key' });
      } else if (matches.length !== 1) {
        diagnostics.push({
          relation,
          code: matches.length ? 'ambiguous-target' : 'missing-target',
        });
      }
      const target = matches.length === 1 ? matches[0]! : null;
      return Object.freeze({
        family,
        scope,
        source: owner.ref,
        sourceRole: role,
        targetRole,
        relation,
        key,
        sourceEpoch: owner.input.epoch,
        targetEpoch: target?.input.epoch ?? null,
        target: owner.input.available && target?.input.available ? target.ref : null,
      });
    };
    const relationships = owner.input.relationships.flatMap((declaration) => {
      if (!('keys' in declaration)) return [resolveOne(declaration)];
      const { keys, ...group } = declaration;
      const requested = keys.length ? keys : [null];
      const duplicate = new Set(keys).size !== keys.length;
      if (duplicate) diagnostics.push({ relation: group.relation, code: 'duplicate-key' });
      const resolved = requested.map((key) => resolveOne({ ...group, key }));
      // The current group has one ordered lease per key. If any key cannot name a
      // unique current view, no reference from this group is published.
      const live = !duplicate && resolved.every((entry) => entry.target !== null);
      const repeatedSelf =
        group.includeSelf === true && resolved.some((entry) => entry.target === owner.ref);
      if (repeatedSelf) diagnostics.push({ relation: group.relation, code: 'duplicate-key' });
      const current = live && !repeatedSelf;
      const result = resolved.map((entry) =>
        Object.freeze({ ...entry, group: true as const, target: current ? entry.target : null })
      );
      // The owner's existing view lease is the final reference; it needs no
      // keyed registration and cannot stand in for an empty or invalid group.
      if (group.includeSelf === true && current && group.role)
        result.push(
          Object.freeze({
            family: group.family,
            scope: group.scope,
            source: owner.ref,
            sourceRole: group.role,
            targetRole: group.role,
            relation: group.relation,
            key: null,
            sourceEpoch: owner.input.epoch,
            targetEpoch: owner.input.epoch,
            target: owner.ref,
            group: true as const,
            self: true as const,
          })
        );
      return result;
    });
    return {
      relationships: Object.freeze(relationships),
      diagnostics: Object.freeze(diagnostics.map((diagnostic) => Object.freeze(diagnostic))),
    };
  };

  const publish = () => {
    changed = true;
    if (publishing) return;
    publishing = true;
    const failed = new Set<Owner>();
    const errors: unknown[] = [];
    try {
      while (changed || pending.size) {
        changed = false;
        // Build the lookup before publishing. A reentrant change starts a
        // fresh sweep with the current memberships.
        const partsByScope: PartsByScope = new Map();
        for (const owner of owners.values()) {
          for (const part of owner.input.parts) {
            if (part.scope == null) continue;
            const entries = partsByScope.get(part.scope);
            if (entries) entries.push({ owner, part });
            else partsByScope.set(part.scope, [{ owner, part }]);
          }
        }
        // Publish every new resolution before invoking a projection callback.
        for (const owner of owners.values()) {
          const next = resolve(owner, partsByScope);
          if (
            sameList(next.relationships, owner.resolution.relationships) &&
            sameList(next.diagnostics, owner.resolution.diagnostics)
          )
            continue;
          owner.resolution = next;
          pending.add(owner);
        }
        for (const owner of pending) {
          pending.delete(owner);
          if (failed.has(owner)) continue;
          try {
            if (owners.get(owner.ref) === owner) owner.notify();
          } catch (error) {
            failed.add(owner);
            errors.push(error);
          }
          if (changed) break;
        }
      }
    } finally {
      publishing = false;
      for (const owner of failed) {
        if (owners.get(owner.ref) === owner) pending.add(owner);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors);
  };

  return {
    createOwner(ref: A11ySemanticObjectRef, notify: () => void): A11yPartOwner {
      const owner: Owner = {
        ref,
        notify,
        input: EMPTY_INPUT,
        resolution: EMPTY_RESOLUTION,
      };
      owners.set(ref, owner);
      return {
        update(snapshot) {
          if (owners.get(ref) !== owner) return;
          const previous = owner.input;
          if (snapshot.epoch < previous.epoch) return;
          if (
            previous.epoch === snapshot.epoch &&
            previous.available === snapshot.available &&
            sameList(previous.parts, snapshot.parts) &&
            sameList(previous.relationships, snapshot.relationships)
          ) {
            if (pending.size) publish();
            return;
          }
          // Replacing the complete record atomically removes the old tuple and
          // installs the new one; observers cannot see membership in both.
          owner.input = {
            epoch: snapshot.epoch,
            available: snapshot.available,
            parts: snapshot.parts.map((part) => ({ ...part })),
            relationships: snapshot.relationships.map((relation) =>
              'keys' in relation
                ? { ...relation, keys: Object.freeze([...relation.keys]) }
                : { ...relation }
            ),
          };
          publish();
        },
        getRelationships: () => owner.resolution.relationships,
        getDiagnostics: () => owner.resolution.diagnostics,
        dispose() {
          if (owners.get(ref) !== owner) return;
          owners.delete(ref);
          pending.delete(owner);
          owner.input = EMPTY_INPUT;
          owner.resolution = EMPTY_RESOLUTION;
          publish();
        },
      };
    },
  };
}

export const A11Y_PART_RELATIONSHIPS = createA11yPartRelationshipRegistry();
