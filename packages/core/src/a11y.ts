import type { State } from './state';
import type { AnatomyFamily } from './anatomy';
import type { ProtoEventControl } from '@proto.ui/types';

declare const A11Y_SEMANTIC_OBJECT_REF: unique symbol;

export type A11ySemanticObjectRef = {
  readonly [A11Y_SEMANTIC_OBJECT_REF]: true;
};

const semanticObjectRefs = new WeakSet<object>();

export function createA11ySemanticObjectRef(): A11ySemanticObjectRef {
  const value = Object.freeze({});
  // This factory is the only constructor for the otherwise unforgeable type-only brand.
  const ref = value as unknown as A11ySemanticObjectRef;
  semanticObjectRefs.add(ref);
  return ref;
}

export function isA11ySemanticObjectRef(value: unknown): value is A11ySemanticObjectRef {
  return typeof value === 'object' && value !== null && semanticObjectRefs.has(value);
}

export type A11yRole = string;
export type A11yRoleTarget = A11yRole | State<A11yRole>;

export type A11yTextTarget = string | State<string | null | undefined>;
export type A11yTextAlternative = { kind: 'content' } | { kind: 'text'; value: A11yTextTarget };

export type A11yStateKey = string;
export type A11yActionKey = string;
export type A11yRelationKey = string;

export type A11yPartKey = string | State<string | null | undefined>;

export type A11yPartDeclaration = {
  key: A11yPartKey;
};

export type A11yPartRelationTarget = {
  kind: 'part';
  family: AnatomyFamily;
  role: string;
  key: A11yPartKey;
};

/** A single ordered same-domain group; every key must resolve or none is projected. */
export type A11yPartGroupRelationTarget = {
  kind: 'partGroup';
  family: AnatomyFamily;
  role: string;
  keys: readonly string[];
  includeSelf?: true;
};

/** Runtime/host transport, completed from the current Anatomy and view bindings. */
export type A11yPartRelationshipSnapshot = {
  family: AnatomyFamily;
  scope: unknown;
  source: A11ySemanticObjectRef;
  sourceRole: string | null;
  targetRole: string;
  relation: A11yRelationKey;
  key: string | null;
  sourceEpoch: number;
  targetEpoch: number | null;
  target: A11ySemanticObjectRef | null;
  /** Group entries must be validated together in the requested key order. */
  group?: true;
  /** The final member is the existing source view, not a keyed registration. */
  self?: true;
};

export type A11yStateBinding<V = unknown> = {
  key: A11yStateKey;
  state: State<V>;
  when?: State<boolean>;
};

export type A11yActionSpec = {
  event?: string;
};

/**
 * Finite numeric request from a host implementing the SetValue action bridge.
 * This is a host payload schema, not a portable semantic Event or a State write.
 * The GPUI compiler proves it from a preceding setValue action declaration.
 */
export type A11ySetValueEventPayload = Readonly<{
  type: string;
  value: number;
  control: ProtoEventControl;
}>;

export type A11yRelationTarget =
  | string
  | State<string | null | undefined>
  | A11ySemanticObjectRef
  | readonly A11ySemanticObjectRef[]
  | A11yPartRelationTarget
  | A11yPartGroupRelationTarget;
export type A11yRelationSnapshotTarget =
  | string
  | null
  | undefined
  | readonly A11ySemanticObjectRef[];
export type A11yIdentityTarget = string | State<string | null | undefined>;
export type A11yRelationMode = 'replace' | 'append';

export type A11yRelationSpec = {
  target: A11yRelationTarget;
  mode?: A11yRelationMode;
};

// C-A11Y-0001-L — tree behavior may follow governed state; snapshots resolve it to booleans.
export type A11yTreeBehavior = {
  hidden?: boolean | State<boolean>;
  mergeChildren?: boolean | State<boolean>;
};

export type A11yTreeSnapshot = {
  hidden?: boolean;
  mergeChildren?: boolean;
};

export type A11ySemanticObjectSnapshot = {
  objectRef: A11ySemanticObjectRef;
  id?: string | null;
  role?: A11yRole;
  name?: A11yTextAlternative;
  description?: A11yTextAlternative;
  states: Record<A11yStateKey, unknown>;
  actions: Record<A11yActionKey, A11yActionSpec>;
  relations: Record<A11yRelationKey, A11yRelationSnapshotTarget>;
  relationModes?: Record<A11yRelationKey, A11yRelationMode>;
  viewEpoch?: number;
  partRelationships?: readonly A11yPartRelationshipSnapshot[];
  tree?: A11yTreeSnapshot;
  level?: number;
};

/** Setup-only declarations for the current logical instance; acquired through asAccessible(). */
export type AccessibleHandle = {
  part(family: AnatomyFamily, declaration: A11yPartDeclaration): void;
  id(target: A11yIdentityTarget): void;
  role(role: A11yRoleTarget): void;
  name(value: A11yTextTarget): void;
  nameFromContent(): void;
  description(value: A11yTextTarget): void;
  state<V>(key: A11yStateKey, handle: State<V>, options?: { when?: State<boolean> }): void;
  action(key: A11yActionKey, spec?: A11yActionSpec): void;
  relation(key: A11yRelationKey, spec: A11yRelationSpec): void;
  tree(patch: A11yTreeBehavior): void;
  level(value: number | State<number>): void;
};
