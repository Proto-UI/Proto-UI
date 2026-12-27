import {
  necessaryPositiveReads,
  hasClosedBooleanReadSyntax,
  attachAuthoringRuleProjection,
} from './authoring-rule-projection.ts';
import type {
  ContextKey as HostKey,
  JsonObject,
  PropsBaseType,
  SemanticEventType,
} from '@proto.ui/types';
import type { A11yPartRelationTarget, AccessibleHandle } from './a11y';
import type { AnatomyPartView } from './anatomy';
import type { AxisInputHandle, AxisInputSample } from './axis-input';
import type { ControlLabelFacade } from './control-label';
import type {
  FocusableHandle,
  FocusEntryHandle,
  FocusRovingConfigPatch,
  FocusRovingHandle,
  FocusScopeHandle,
} from './focus';
import type { DefHandle, RendererHandle, RunHandle, RuleIntent } from './handles';
import { assertTwTokenV0 } from './spec/feedback/tokens.ts';
import {
  declareMotion,
  motionSettled,
  type HitParticipationRuntimeFacade,
  type ImageViewRuntimeFacade,
  type TextControlRuntimeFacade,
} from './authoring-motion.ts';
import type { AuthoringLayer, AuthoringLayerHost } from './authoring-layer';
import type { ImageViewHandle } from './image-view';
import {
  declareModule,
  moduleDeclaration,
  type Prototype,
  type PrototypeModuleDeclaration,
} from './prototype.ts';
import type { ScrollSurfaceHandle } from './scroll';
import type { OwnedDecorationTarget, StyleHandle } from './spec/feedback/style';
import { normalizeChildren, type TemplateChildrenInput } from './spec/template.ts';
import type { TextControlEvent, TextControlHandle } from './text-control';
import {
  hasNumberListOnlyConstraints,
  numberConstraintViolation,
  numberListConstraintViolation,
  validateNumberConstraintsSpec,
  validateNumberListConstraintsSpec,
} from './authoring-constraints.ts';
import {
  AUTHORING_ACCESSIBLE_ROLES,
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  AUTHORING_HIT_PARTICIPATION_MODES,
  AUTHORING_PREFERENCE_KEYS,
  AUTHORING_PROP_EMPTY_MODES,
  type AuthoringAccessibleRoleValue,
  type AuthoringAccessibleStateKey,
  type AuthoringHitParticipationMode,
  type AuthoringPreferenceKey,
} from './authoring-contract.ts';
import {
  createAnatomyOrder,
  createAnatomyFamily,
  getAnatomyRoles,
  normalizeKeyFacts,
  normalizePointerFacts,
  normalizePreferenceValue,
  normalizePressCommitFacts,
  normalizeTextEditFacts,
  wrapOrderedParts,
} from './authoring-capabilities.ts';
import type {
  Accessible,
  AccessibleAutocompleteValue,
  AccessibleCheckedValue,
  AccessibleHasPopupValue,
  AccessibleLiveValue,
  AccessibleOrientationValue,
  AccessibleRole,
  AccessibleRoleValue,
  AccessibleStateKey,
  AccessibleStateValues,
  ActionContext,
  ActionHandle,
  AnatomyDefinition,
  AnatomyCardinality,
  AnatomyFamilySpec,
  AnatomyRelation,
  AnatomyFamily,
  AnatomyOrder,
  AsHook,
  AuthoringTemplateNode,
  AuthoringTemplateChildren,
  AxisSample,
  ConsumedContext,
  ContextDefinition,
  ContextKey,
  ControlLabel,
  Definition,
  DerivedHandle,
  DismissReason,
  EventDefinition,
  EventHandle,
  ExposeDefinition,
  Field,
  FileSelectionFacts,
  Focusable,
  FocusRequestOptions,
  FocusRoving,
  FocusRovingOptions,
  FocusScopeOptions,
  GeometrySample,
  Handle,
  HitParticipationMode,
  ImageStatus,
  InputEvent,
  InputReadContext,
  InputResponse,
  KeyFacts,
  LifecycleDefinition,
  MaterialBackend,
  MaterialCandidate,
  MaterialDecision,
  MaterialIntent,
  MaterialMotion,
  MaterialSample,
  MaterialSourceRequest,
  MetaDefinition,
  NativeDefinition,
  NumberConstraints,
  NumberListConstraints,
  NumberListSortOrder,
  Option,
  OrderedParts,
  OverlayAlign,
  OverlayPlacement,
  PartRoles,
  PartView,
  PointerFacts,
  PositionSample,
  PreferenceHandle,
  PreferenceKey,
  PreferenceValues,
  Presence,
  PresenceSample,
  PressCommitFacts,
  PropHandle,
  Props,
  PropsDefinition,
  ReadContext,
  ReadHandle,
  Renderer,
  ScrollSample,
  StateDefinition,
  StateHandle,
  StyleTokens,
  TableCoordinates,
  TextEditFacts,
  TextOperations,
  ListOperations,
  TextSelectionFacts,
  ViewDefinition,
  ViewStamp,
  WatchedHandle,
  WindowSample,
} from './authoring-types.ts';
import {
  normalizeRootSurfaceContract,
  isNeutralRootSurfaceLayoutToken,
  type RootSurfaceContract,
  type RootSurfaceTarget,
} from './root-surface.ts';
import { registerAuthoringPrototype } from './internal/authoring-host.ts';
import { bindings } from './authoring-bindings.ts';
import { createHandle, isCoreHandle } from './handle.ts';
import { inputValue, InputRejection } from './authoring-input.ts';
import { createTaskGroup, type TaskGroup, type TaskHost } from './authoring-task.ts';
import {
  createProjection,
  createQueue,
  deliver,
  observeDelivery,
  unchanged,
  type Changes,
  type Effect,
  type Outcome,
} from './authoring-publication.ts';
import { tryGetActiveAsHookContext } from './internal.ts';
import { equalValues } from './internal/value-equality.ts';
import { snapshotMaterialCandidate, snapshotMaterialSlot } from './material.ts';

/**
 * Plain data is an object that Core did not allocate as a handle, whose
 * prototype is `Object.prototype` or `null`, and which has no own symbol-keyed
 * property. Everything else is an identity value. String data fields, including
 * `__brand`, never decide identity: `createContextKey` and `createAnatomyFamily`
 * results are registered handles (see `./handle`), while a record that merely
 * carries the same fields stays ordinary data.
 */
function isOpaqueIdentity(value: object): boolean {
  if (isCoreHandle(value)) return true;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return true;
  return Object.getOwnPropertySymbols(value).length > 0;
}
/**
 * Structural equality for Proto composite values (records, lists, Presence, Result)
 * and IEEE language equality for scalars; handles compare by identity.
 *
 * Parity with compiled targets (C-COMPILER-FOUNDATION-0001-EQUALITY):
 * - `+0` and `-0` compare equal; `NaN` compares unequal to every number including itself,
 *   even when the same record or array reference is passed on both sides.
 * - Plain records and lists compare own structure and values recursively.
 * - Non-plain or symbol-keyed handles compare by explicit reference identity; compiled
 *   records only have string-named fields, so every compiled record is plain data here.
 */
export function equals<Value>(left: Value, right: Value): boolean {
  return equalValues(left, right, (a, b) => !isOpaqueIdentity(a) && !isOpaqueIdentity(b));
}
export { createAnatomyFamily };
export type {
  Accessible,
  AccessibleAutocompleteValue,
  AccessibleCheckedValue,
  AccessibleHasPopupValue,
  AccessibleLiveValue,
  AccessibleOrientationValue,
  AccessibleRole,
  AccessibleRoleValue,
  AccessibleStateKey,
  AccessibleStateValues,
  ActionContext,
  ActionHandle,
  AnatomyDefinition,
  AnatomyCardinality,
  AnatomyFamilySpec,
  AnatomyRelation,
  AnatomyFamily,
  AnatomyOrder,
  AsHook,
  AuthoringTemplateNode as TemplateNode,
  AuthoringTemplateChildren as TemplateChildren,
  AxisSample,
  ConsumedContext,
  ContextDefinition,
  ContextKey,
  ControlLabel,
  Definition,
  DerivedHandle,
  DismissReason,
  EventDefinition,
  EventHandle,
  ExposeDefinition,
  FileSelectionFacts,
  Focusable,
  FocusRequestOptions,
  FocusRoving,
  FocusRovingOptions,
  FocusScopeOptions,
  GeometrySample,
  HitParticipationMode,
  ImageStatus,
  InputReadContext,
  InputResponse,
  KeyFacts,
  LifecycleDefinition,
  MaterialBackend,
  MaterialCandidate,
  MaterialDecision,
  MaterialIntent,
  MaterialMotion,
  MaterialSample,
  MaterialSourceRequest,
  MetaDefinition,
  NativeDefinition,
  NumberConstraints,
  NumberListConstraints,
  NumberListSortOrder,
  Option,
  OrderedParts,
  OverlayAlign,
  OverlayPlacement,
  PartView,
  PointerFacts,
  PositionSample,
  PreferenceHandle,
  PreferenceKey,
  PreferenceValues,
  Presence,
  PresenceSample,
  PressCommitFacts,
  PropHandle,
  PropsDefinition,
  ReadContext,
  ReadHandle,
  Renderer,
  ScrollSample,
  StateDefinition,
  StateHandle,
  StyleTokens,
  TableCoordinates,
  TextEditFacts,
  TextOperations,
  ListOperations,
  TextSelectionFacts,
  ViewDefinition,
  ViewStamp,
  WindowSample,
};
export {
  bindTaskExtern,
  declareExtern,
  delay,
  type ExternHandle,
  type TaskContext,
  type TaskExtern,
  type TaskHandle,
  type Result,
} from './authoring-task.ts';
export { InputRejection } from './authoring-input.ts';
export { tw } from './spec/feedback/style.ts';
export type { SvgFactories, SvgTemplateNode as SvgNode } from './spec/template.ts';
export type { OwnedDecorationTarget } from './spec/feedback/style';
export type { Prototype } from './prototype';

export const text: TextOperations = /* @__PURE__ */ Object.freeze({
  fold: (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(),
  contains: (value: string, query: string) => value.includes(query),
  fromNumber: (value: number) => {
    if (typeof value !== 'number') {
      throw new TypeError('[Authoring] text.fromNumber requires a number');
    }
    return String(value);
  },
});

export const list: ListOperations = /* @__PURE__ */ Object.freeze({
  copy: (values: readonly string[]) => [...values],
  contains: (values: readonly string[], item: string) => values.includes(item),
  unique: (values: readonly string[]) => {
    const out: string[] = [];
    for (const value of values) if (!out.includes(value)) out.push(value);
    return out;
  },
  without: (values: readonly string[], item: string) => values.filter((value) => value !== item),
  append: (values: readonly string[], item: string) => [...values, item],
  take: (values: readonly string[], count: number) =>
    Number.isNaN(count) || count <= 0 ? [] : values.slice(0, Math.trunc(count)),
  length: (values: readonly string[]) => values.length,
  concat: (left: readonly string[], right: readonly string[]) => [...left, ...right],
  retain: (values: readonly string[], allowed: readonly string[]) => {
    const keep = new Set(allowed);
    return values.filter((value) => keep.has(value));
  },
  withoutAll: (values: readonly string[], blocked: readonly string[]) => {
    const drop = new Set(blocked);
    return values.filter((value) => !drop.has(value));
  },
});

const OPTION_NONE = /* @__PURE__ */ Object.freeze({ kind: 'none' as const });

// 0: string, 1: boolean, 2: number, 3: string-or-undefined, 4: multiline number, 5: multiline wrap.
const TEXT_CONTROL_SYNC_FIELDS = [
  ['defaultValue', 0],
  ['disabled', 1],
  ['readOnly', 1],
  ['placeholder', 0],
  ['required', 1],
  ['autoComplete', 0],
  ['minLength', 2],
  ['maxLength', 2],
  ['name', 0],
  ['inputMode', 3],
  ['enterKeyHint', 3],
  ['rows', 4],
  ['cols', 4],
  ['wrap', 5],
] as const;

function assertContextKey(key: unknown, op: string): asserts key is HostKey {
  if (
    !key ||
    typeof key !== 'object' ||
    (key as { __brand?: unknown }).__brand !== 'ContextKey' ||
    typeof (key as { debugName?: unknown }).debugName !== 'string'
  )
    throw new TypeError(`[Authoring] ${op} requires a key from createContextKey`);
}
export function createContextKey<T>(debugName: string): ContextKey<T> {
  return createHandle({ __brand: 'ContextKey' as const, debugName }) as ContextKey<T>;
}
interface Installation {
  def: Definition;
  hooks: Map<object, unknown>;
  active: Set<object>;
  traits: Map<string, unknown>;
  sourceName: string;
  focusable(): Focusable;
  accessible(): Accessible;
  trigger(): void;
  controlLabel(): ControlLabel;
  focusScope(options: FocusScopeOptions): void;
  focusRoving(options?: FocusRovingOptions): FocusRoving;
}
let installation: Installation | undefined;
const bridgedOwners = new WeakMap<
  object,
  {
    owner: Installation;
    setDeclaring(next: boolean): void;
    installLifecycle(): void;
    lifecycleInstalled: boolean;
  }
>();

function requireSetup(name: string): Installation {
  if (!installation) throw new Error(`[Authoring] ${name} requires setup`);
  return installation;
}
export function asFocusable(): Focusable {
  const owner = requireSetup('asFocusable');
  if (owner.traits.has('asFocusable')) return owner.traits.get('asFocusable') as Focusable;
  const facade = owner.focusable();
  owner.traits.set('asFocusable', facade);
  return facade;
}

export function asAccessible(): Accessible {
  const owner = requireSetup('asAccessible');
  if (owner.traits.has('asAccessible')) return owner.traits.get('asAccessible') as Accessible;
  const facade = owner.accessible();
  owner.traits.set('asAccessible', facade);
  return facade;
}

export function asTrigger(): void {
  const owner = requireSetup('asTrigger');
  if (owner.traits.has('asTrigger')) return;
  owner.trigger();
  owner.traits.set('asTrigger', true);
}

export function asControlLabel(): ControlLabel {
  const owner = requireSetup('asControlLabel');
  if (owner.traits.has('asControlLabel')) return owner.traits.get('asControlLabel') as ControlLabel;
  const facade = owner.controlLabel();
  owner.traits.set('asControlLabel', facade);
  return facade;
}

export function asFocusScope(options: FocusScopeOptions): void {
  requireSetup('asFocusScope').focusScope(options);
}

const IMAGE_VIEW_MODULE_DECLARATION: PrototypeModuleDeclaration<{
  source: string;
  alternativeText: string;
  a11yMode: 'informative' | 'decorative';
  fit: 'contain' | 'cover' | 'fill';
}> = declareModule(moduleDeclaration('@proto.ui/image-view/declaration'), {
  source: '',
  alternativeText: '',
  a11yMode: 'informative',
  fit: 'contain',
});

const TEXT_CONTROL_SINGLE_MODULE_DECLARATION: PrototypeModuleDeclaration<{
  content: 'plain-text';
  lineMode: 'single';
  engine: 'host';
}> = declareModule(moduleDeclaration('@proto.ui/text-control/declaration'), {
  content: 'plain-text',
  lineMode: 'single',
  engine: 'host',
});

const TEXT_CONTROL_MULTILINE_MODULE_DECLARATION: PrototypeModuleDeclaration<{
  content: 'plain-text';
  lineMode: 'multiline';
  engine: 'host';
}> = declareModule(moduleDeclaration('@proto.ui/text-control/declaration'), {
  content: 'plain-text',
  lineMode: 'multiline',
  engine: 'host',
});

let probingModules: Set<PrototypeModuleDeclaration> | null = null;
const probeStub: any = new Proxy(() => probeStub, {
  get(_target, prop) {
    if (prop === Symbol.toPrimitive) return () => '';
    if (prop === 'then') return undefined;
    return probeStub;
  },
  apply() {
    return probeStub;
  },
});

const probeDef: Definition = new Proxy(probeStub, {
  get(_target, prop) {
    if (prop === 'native') {
      return new Proxy(probeStub, {
        get(_t, nativeProp) {
          if (nativeProp === 'imageView') {
            return () => {
              probingModules?.add(IMAGE_VIEW_MODULE_DECLARATION);
              return probeStub;
            };
          }
          if (nativeProp === 'textControl') {
            return (options?: { lineMode?: string }) => {
              probingModules?.add(
                options?.lineMode === 'multiline'
                  ? TEXT_CONTROL_MULTILINE_MODULE_DECLARATION
                  : TEXT_CONTROL_SINGLE_MODULE_DECLARATION
              );
              return probeStub;
            };
          }
          return probeStub;
        },
      });
    }
    return probeStub;
  },
}) as unknown as Definition;

function discoverAuthoringModules(
  setup: (def: Definition) => unknown
): readonly PrototypeModuleDeclaration[] {
  const collected = new Set<PrototypeModuleDeclaration>();
  const prevInstallation = installation;
  const prevProbing = probingModules;
  const probeInstallation: Installation = {
    def: probeDef,
    hooks: new Map(),
    active: new Set(),
    traits: new Map(),
    sourceName: '<module-probe>',
    focusable: () => probeStub as unknown as Focusable,
    accessible: () => probeStub as unknown as Accessible,
    trigger: () => undefined,
    controlLabel: () => probeStub as unknown as ControlLabel,
    focusScope: () => undefined,
    focusRoving: () => probeStub as unknown as FocusRoving,
  };
  installation = probeInstallation;
  probingModules = collected;
  try {
    setup(probeDef);
  } catch {
    // Module discovery is best-effort static probing; setup validation happens at real install time.
  } finally {
    installation = prevInstallation;
    probingModules = prevProbing;
  }
  return Object.freeze([...collected]);
}

export function defineAsHook<T>(declaration: {
  name: string;
  setup(def: Definition): T;
  projectHandle?(captured: any, setupResult: T): T;
}): AsHook<T> {
  const discoveredModules = discoverAuthoringModules(declaration.setup);
  function install(): T {
    if (probingModules) {
      for (const mod of discoveredModules) probingModules.add(mod);
      return probeStub as T;
    }
    const ctx = tryGetActiveAsHookContext();
    if (installation && (!ctx || bridgedOwners.get(ctx.def)?.owner !== installation)) {
      const owner = installation;
      if (owner.hooks.has(install)) {
        ctx?.rt?.register?.(declaration.name, { privileged: false, mode: 'once' });
        return owner.hooks.get(install) as T;
      }
      if (owner.active.has(install))
        throw new Error(`[Authoring] recursive hook ${declaration.name}`);
      ctx?.rt?.register?.(declaration.name, { privileged: false, mode: 'once' });
      owner.active.add(install);
      const prevSource = owner.sourceName;
      owner.sourceName = declaration.name;
      try {
        const result = declaration.setup(owner.def);
        owner.hooks.set(install, result);
        return result;
      } finally {
        owner.sourceName = prevSource;
        owner.active.delete(install);
      }
    }
    if (!ctx) throw new Error(`[Authoring] ${declaration.name} requires setup`);
    ctx.rt.ensureSetup(`asHook(${declaration.name})`);
    const reg = ctx.rt.register(declaration.name, { privileged: false, mode: 'once' });
    let bridge = bridgedOwners.get(ctx.def);
    if (!bridge) {
      const created = createAuthoringOwner(
        ctx.def,
        declaration.name,
        (child) => child,
        undefined,
        true
      );
      bridge = {
        owner: created.owner,
        setDeclaring: created.setDeclaring,
        installLifecycle: created.installLifecycle,
        lifecycleInstalled: false,
      };
      bridgedOwners.set(ctx.def, bridge);
    }
    const { owner } = bridge;
    if (owner.hooks.has(install)) {
      const cached = owner.hooks.get(install) as T;
      ctx.rt.recordAsHookResult({
        name: declaration.name,
        order: reg.order,
        privileged: false,
        mode: 'once',
        result: (reg.state.result ?? {}) as never,
        handle: cached,
      });
      return cached;
    }
    if (owner.active.has(install))
      throw new Error(`[Authoring] recursive hook ${declaration.name}`);
    owner.active.add(install);
    const prevSource = owner.sourceName;
    owner.sourceName = declaration.name;
    ctx.rt.beginCapture(declaration.name, {
      order: reg.order,
      privileged: false,
      mode: 'once',
    });
    let captureOpen = true;
    const prevInstallation = installation;
    installation = owner;
    bridge.setDeclaring(true);
    try {
      const hookResult = declaration.setup(owner.def);
      const rawCaptured = ctx.rt.endCapture(undefined);
      captureOpen = false;
      const publicStateHandles = rawCaptured.stateHandles
        ? Object.fromEntries(
            Object.entries(rawCaptured.stateHandles).filter(
              ([key]) => !key.startsWith('__authoring_')
            )
          )
        : undefined;
      const captured = {
        ...rawCaptured,
        ...(publicStateHandles && Object.keys(publicStateHandles).length > 0
          ? { stateHandles: Object.freeze(publicStateHandles) }
          : { stateHandles: undefined }),
        ...(rawCaptured.getState
          ? {
              getState(name: string) {
                return name.startsWith('__authoring_') ? undefined : rawCaptured.getState?.(name);
              },
            }
          : {}),
      };
      reg.state.result = captured;
      const projected = declaration.projectHandle?.(captured, hookResult);
      const merged = (
        projected && typeof projected === 'object'
          ? declaration.projectHandle &&
            declaration.projectHandle.length <= 1 &&
            hookResult &&
            typeof hookResult === 'object'
            ? Object.assign(Object.create(null), captured, hookResult, projected)
            : Object.assign(Object.create(null), captured, projected)
          : hookResult && typeof hookResult === 'object'
            ? Object.assign(Object.create(null), captured, hookResult)
            : captured
      ) as T;
      owner.hooks.set(install, merged);
      ctx.rt.recordAsHookResult({
        name: declaration.name,
        order: reg.order,
        privileged: false,
        mode: 'once',
        result: captured,
        handle: merged,
      });
      if (!prevInstallation && !bridge.lifecycleInstalled) {
        bridge.lifecycleInstalled = true;
        bridge.installLifecycle();
      }
      return merged;
    } catch (error) {
      if (captureOpen) ctx.rt.abortCapture();
      throw error;
    } finally {
      installation = prevInstallation;
      owner.sourceName = prevSource;
      owner.active.delete(install);
    }
  }
  Object.defineProperty(install, 'kind', { value: 'asHook' });
  Object.defineProperty(install, 'definition', { value: declaration });
  Object.defineProperty(install, 'modules', { value: discoveredModules });
  return install as AsHook<T>;
}

export type {
  RootSurfaceContentModel,
  RootSurfaceContract,
  RootSurfaceLayoutPolicy,
  RootSurfaceLayoutToken,
  RootSurfaceResolution,
  RootSurfaceTarget,
} from './root-surface.ts';

export interface AuthoringHost {
  target: TaskHost['target'];
  bind?: TaskHost['bind'];
  onInputRejection?(reason: InputRejection): void;
  onTaskError?(error: unknown): void;
}
interface Declaration {
  name: string;
  /** Explicit embodied Root Surface contract for every standalone authoring declaration. */
  rootSurface: RootSurfaceContract;
  setup(def: Definition): (renderer: Renderer) => AuthoringTemplateChildren;
}
type Bridge = (spec: Prototype) => Prototype;
export { bindAuthoring } from './internal/authoring-host.ts';

export function definePrototype(decl: Declaration): Prototype {
  if (!decl.name.trim() || typeof decl.setup !== 'function')
    throw new TypeError('[Authoring] expected a named prototype with setup');
  if (decl.rootSurface === undefined)
    throw new TypeError(
      '[RootSurface] Standalone authoring requires an explicit rootSurface contract.'
    );
  const rootSurface = normalizeRootSurfaceContract(decl.rootSurface);
  const discoveredModules = discoverAuthoringModules(decl.setup);
  const resolvedDecl = { ...decl, rootSurface };
  const proto: Prototype = {
    name: decl.name,
    rootSurface,
    ...(discoveredModules.length > 0 ? { modules: discoveredModules } : {}),
    setup: (def) => installOwner(def, resolvedDecl, (child) => child),
  };
  registerAuthoringPrototype(proto, (def, bind, host) =>
    installOwner(def, resolvedDecl, bind, host)
  );
  return proto;
}

type AnyRead = WatchedHandle | ReadHandle<unknown>;
type TaskLifetime = Pick<TaskGroup<[], void>, 'bindView' | 'dispose'>;
type Signal = ActionHandle<[], void>;
type Projection = ReturnType<typeof createProjection>;
type Provider = { key: HostKey; compute: (read: ReadContext) => unknown; current?: unknown };
type ReactiveSync = {
  compute: (read: ReadContext) => unknown;
  apply: (value: unknown) => void;
  current?: unknown;
};

type FocusRuntimeFacade = {
  getFocusable<P extends PropsBaseType = PropsBaseType>(): FocusableHandle<P>;
  getEntry<P extends PropsBaseType = PropsBaseType>(): FocusEntryHandle<P>;
  getRoving<P extends PropsBaseType = PropsBaseType>(): FocusRovingHandle<P>;
  getScope<P extends PropsBaseType = PropsBaseType>(): FocusScopeHandle<P>;
};
type TriggerRuntimeFacade = { apply(): void };
type OverlayRuntimeFacade = {
  createLayer(host: AuthoringLayerHost): AuthoringLayer;
};
type AxisRuntimeFacade = { declare<P extends PropsBaseType = PropsBaseType>(): AxisInputHandle<P> };
type ScrollRuntimeFacade = {
  getSurface<P extends PropsBaseType = PropsBaseType>(): ScrollSurfaceHandle<P>;
};
type RuleMetaRuntimeFacade = { get(key: string): unknown };

/** Only ordinary Proto values cross an instance boundary. Never freeze caller-owned data. */
function snapshot(value: unknown): unknown {
  if (value === undefined || typeof value === 'function')
    throw new TypeError('[Authoring] expected data');
  if (value === null) return null;
  if (typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value))
    throw new TypeError('[Authoring] invalid Unicode');
  if (typeof value !== 'object' || isCoreHandle(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(snapshot));
  if (isOpaqueIdentity(value)) throw new TypeError('[Authoring] expected a plain record');
  return Object.freeze(
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshot(item)]))
  );
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && !/[\uD800-\uDFFF]/u.test(item))
  );
}

function isNumberArray(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'number');
}

function defaultMatchesFieldType(type: string, d: unknown, options?: readonly string[]): boolean {
  switch (type) {
    case 'enum':
      return typeof d === 'string' && !/[\uD800-\uDFFF]/u.test(d) && Boolean(options?.includes(d));
    case 'string':
      return typeof d === 'string' && !/[\uD800-\uDFFF]/u.test(d);
    case 'number':
      return typeof d === 'number' && Number.isFinite(d);
    case 'boolean':
      return typeof d === 'boolean';
    case 'string-list':
      return isStringArray(d);
    default:
      return isNumberArray(d) && d.every((item) => Number.isFinite(item));
  }
}

// Private envelope for 0.4 Context values that are not records (primitives, arrays, null).
// Records travel unchanged so 0.3 consumers read their fields directly and own `value` stays intact.
const CONTEXT_ENVELOPE = '__proto_ui_authoring_context_envelope__';
const CONTEXT_MISSING = {};

function wrapProvidedContext(next: unknown): JsonObject {
  return next !== null && typeof next === 'object' && !Array.isArray(next)
    ? (next as JsonObject)
    : ({ [CONTEXT_ENVELOPE]: 1, value: next } as JsonObject);
}

function providedContextValue(next: unknown): unknown {
  if (next === null || typeof next !== 'object' || Array.isArray(next)) return CONTEXT_MISSING;
  if (!Object.hasOwn(next, CONTEXT_ENVELOPE)) return next;
  const provided = next as Record<string, unknown>;
  return provided[CONTEXT_ENVELOPE] === 1 && Object.hasOwn(provided, 'value')
    ? provided.value
    : CONTEXT_MISSING;
}

function resolveInput<T>(read: ReadContext, input: T | ReadHandle<T>): T {
  return typeof input === 'object' && input !== null && isCoreHandle(input)
    ? (read.get(input as ReadHandle<T>) as T)
    : (input as T);
}

function createAuthoringOwner(
  def: DefHandle<PropsBaseType>,
  ownerName: string,
  bind: Bridge,
  host?: AuthoringHost,
  bridged = false,
  rootSurface?: RootSurfaceContract
) {
  const activeContext = tryGetActiveAsHookContext();
  const facades = activeContext?.facades ?? {};
  const invokeInCallbackScope = activeContext?.invokeInCallbackScope;
  const statePort = (activeContext?.ports as Record<string, unknown> | undefined)?.state as
    | {
        set?(handle: unknown, value: unknown): void;
        watch?(
          handle: unknown,
          cb: (ctx: unknown, ev: { type: string; next?: unknown }) => void
        ): () => void;
      }
    | undefined;
  const rulePort = (activeContext?.ports as Record<string, unknown> | undefined)?.rule as
    | {
        registerExtension?(ext: {
          beforePlan?: (ctx: unknown) => unknown;
          transformRules?<R extends { id: number; intent: RuleIntent<PropsBaseType> }>(
            rules: R[]
          ): R[];
        }): void;
        requestStyleReevaluation?(): void;
      }
    | undefined;
  const inputs = new Map<string, { spec: Field; key: object }>();
  const cells: Changes = new Map();
  const initializers = new Map<object, (read: ReadContext) => unknown>();
  const stateConstraints = new Map<object, { name: string; spec: NumberListConstraints }>();
  const derivations = new Map<object, (read: ReadContext) => unknown>();
  const actions = bindings('action', new WeakMap<Handle<'action'>, object>());
  const events = new Map<object, string>();
  const projections: Projection[] = [];
  const providers: Provider[] = [];
  const syncs: ReactiveSync[] = [];
  const dynamicRuleStyles = new Map<number, StyleHandle>();
  let samplingPreferences = false;
  const materialRuleSyncs: {
    when: (read: ReadContext) => boolean;
    active: { set(v: boolean): void };
    current?: boolean;
  }[] = [];
  const consumed = new Map<object, { key: HostKey; optional: boolean }>();
  const controlled = new Map<object, { request: object; local?: object }>();
  const observers: { keys: readonly AnyRead[]; signal: Signal; last?: readonly unknown[] }[] = [];
  const created: ActionHandle<any, any>[] = [];
  const cleanup: Signal[] = [];
  const tasks = new Map<Handle<'task'>, TaskLifetime>();
  const groups = bindings('task', tasks);
  const exposedNames = new Set<string>();
  const commands = new Map<object, (...args: unknown[]) => unknown>();
  const exposedCommands = new Set<object>();
  const preferences = new Map<AuthoringPreferenceKey, PreferenceHandle>();
  const focusFacts: { handle: object; read: () => boolean }[] = [];
  const coreFocusStates = new Map<object, unknown>();
  const bridgedStates = new Map<object, unknown>();
  let installedFocusable: FocusableHandle<PropsBaseType> | undefined;
  let focusableDeclared = false;
  let focusDisabled = false;
  const claimedRoles = new Map<object, string>();
  const declaredCaps = new Set<string>();
  const declaredAccessibleStates = new Set<AuthoringAccessibleStateKey>();
  let declaredAccessibleRole = false;
  let declaredAccessibleTree = false;
  let declaredControlLabel = false;
  const disposers: Effect[] = [];
  let nativeControlKind: 'text-control' | 'image-view' | 'file-picker' | undefined;
  let textControlMultiline = false;
  let bridgeSeq = 0;
  const pendingObservers: Signal[] = [];
  let lifecycleCleanupDepth = 0;
  const { dispatch: rawDispatch, enqueue, reserve, isActive } = createQueue();
  let dispatchDepth = 0;
  function drainObservers() {
    try {
      while (pendingObservers.length && alive) observeDelivery(submit(pendingObservers.shift()!));
    } catch (error) {
      pendingObservers.length = 0;
      throw error;
    }
  }
  function dispatch(next: () => Outcome) {
    if (bridged && isActive()) return next();
    const queued = isActive();
    const runNext =
      queued && invokeInCallbackScope
        ? () => {
            let out!: Outcome;
            invokeInCallbackScope(() => {
              out = next();
              if (out.status === 'committed' && dispatchDepth === 0) drainObservers();
            });
            return out;
          }
        : next;
    dispatchDepth++;
    let result: ReturnType<typeof rawDispatch>;
    try {
      result = rawDispatch(runNext);
    } finally {
      dispatchDepth--;
    }
    if (dispatchDepth === 0 && result.status === 'committed') drainObservers();
    return result;
  }
  const coreStateValue = (s: unknown) => (s as { get?: () => unknown })?.get?.call(s);
  function setCoreState(state: unknown, next: unknown): void {
    if (unchanged(coreStateValue(state), next)) return;
    if (typeof statePort?.set === 'function') statePort.set(state, next);
    else (state as { set?: (value: unknown) => void }).set?.(next);
  }
  function inferDefaultValue(
    target: object,
    seen = new Set<object>()
  ): { known: true; value: unknown } | { known: false } {
    if (seen.has(target)) return { known: false };
    seen.add(target);
    for (const entry of inputs.values()) {
      if (entry.key === target) {
        if ('optional' in entry.spec && entry.spec.optional) {
          return { known: true, value: { kind: 'omitted' } };
        }
        if ('default' in entry.spec && entry.spec.default !== undefined) {
          return { known: true, value: entry.spec.default };
        }
        if (entry.spec.type === 'boolean') return { known: true, value: false };
        if (entry.spec.type === 'string') return { known: true, value: '' };
        if (entry.spec.type === 'number') return { known: true, value: 0 };
        if (entry.spec.type === 'number-list') return { known: true, value: [] };
        if (entry.spec.type === 'enum') {
          return { known: true, value: entry.spec.options[0] ?? '' };
        }
        return { known: false };
      }
    }
    for (const pref of preferences.values()) {
      if (pref === target) return { known: true, value: 'unknown' };
    }
    if (focusFacts.some((fact) => fact.handle === target)) {
      return { known: true, value: false };
    }
    for (const [field, entry] of consumed) {
      if (field === target) {
        return entry.optional ? { known: true, value: OPTION_NONE } : { known: false };
      }
    }
    const dryRead: ReadContext = {
      get: ((dep: object) => {
        const resolved = inferDefaultValue(dep, seen);
        if (!resolved.known) throw new Error('unresolved');
        return resolved.value;
      }) as ReadContext['get'],
    };
    const init = initializers.get(target);
    if (init) {
      try {
        return { known: true, value: snapshot(init(dryRead)) };
      } catch {
        return { known: false };
      }
    }
    const derive = derivations.get(target);
    if (derive) {
      try {
        return { known: true, value: snapshot(derive(dryRead)) };
      } catch {
        return { known: false };
      }
    }
    return { known: false };
  }
  function createCoreState(name: string, handle: object): { set(v: never): void } | null {
    if (typeof def.state?.bool !== 'function') return null;
    for (const entry of inputs.values()) {
      if (entry.key === handle) {
        if ('optional' in entry.spec && entry.spec.optional) return null;
        if (entry.spec.type === 'boolean') {
          return def.state.bool(name, Boolean(entry.spec.default ?? false));
        }
        if (entry.spec.type === 'enum' && typeof def.state.enum === 'function') {
          const opts = [...entry.spec.options];
          const fallback = (entry.spec.default as string | undefined) ?? opts[0] ?? '';
          return def.state.enum(name, fallback, { options: opts });
        }
        if (entry.spec.type === 'string' && typeof def.state.string === 'function') {
          return def.state.string(name, String(entry.spec.default ?? ''));
        }
        if (entry.spec.type === 'number' && typeof def.state.numberDiscrete === 'function') {
          return def.state.numberDiscrete(name, Number(entry.spec.default ?? 0));
        }
        if (entry.spec.type === 'number-list' && typeof def.state.numberList === 'function') {
          return def.state.numberList(
            name,
            Array.isArray(entry.spec.default) ? [...entry.spec.default] : []
          );
        }
        return null;
      }
    }
    const constraint = stateConstraints.get(handle);
    if (constraint) {
      const inferred = inferDefaultValue(handle);
      if (
        hasNumberListOnlyConstraints(constraint.spec) ||
        (inferred.known && Array.isArray(inferred.value))
      ) {
        return typeof def.state.numberList === 'function'
          ? def.state.numberList(
              name,
              inferred.known && Array.isArray(inferred.value)
                ? [...(inferred.value as number[])]
                : []
            )
          : null;
      }
      const initNum =
        inferred.known && typeof inferred.value === 'number'
          ? inferred.value
          : (constraint.spec.min ?? 0);
      if (
        typeof constraint.spec.min === 'number' &&
        typeof constraint.spec.max === 'number' &&
        typeof def.state.numberRange === 'function'
      ) {
        return def.state.numberRange(name, initNum, {
          min: constraint.spec.min,
          max: constraint.spec.max,
        });
      }
      return typeof def.state.numberDiscrete === 'function'
        ? def.state.numberDiscrete(name, initNum)
        : null;
    }
    const inferred = inferDefaultValue(handle);
    if (inferred.known) {
      if (typeof inferred.value === 'boolean') {
        return def.state.bool(name, inferred.value);
      }
      if (typeof inferred.value === 'string' && typeof def.state.string === 'function') {
        return def.state.string(name, inferred.value);
      }
      if (typeof inferred.value === 'number' && typeof def.state.numberDiscrete === 'function') {
        return def.state.numberDiscrete(name, inferred.value);
      }
      if (
        Array.isArray(inferred.value) &&
        inferred.value.length > 0 &&
        inferred.value.every((v) => typeof v === 'number') &&
        typeof def.state.numberList === 'function'
      ) {
        return def.state.numberList(name, [...inferred.value]);
      }
      return null;
    }
    return def.state.bool(name, false);
  }
  let runtime: RunHandle<PropsBaseType>;
  let alive = false;
  let epoch: AbortController | undefined;
  let viewMounted = false;
  let viewGeneration = 0;
  const deferredFocusObservers: Signal[] = [];
  function releaseView() {
    if (viewMounted) viewGeneration++;
    viewMounted = false;
    deferredFocusObservers.length = 0;
    epoch?.abort();
    epoch = undefined;
  }
  let declaring = true;
  let hasRendered = false;
  let renderReads = new Set<object>();

  function ensureSetup(op: string): void {
    if (!declaring) throw new Error(`[Authoring] ${op} requires setup`);
  }
  function readPreferenceValue(
    key: AuthoringPreferenceKey,
    run?: RunHandle<PropsBaseType>
  ): PreferenceValues[AuthoringPreferenceKey] {
    const ruleMeta = facades['rule-meta'] as RuleMetaRuntimeFacade | undefined;
    const direct = normalizePreferenceValue(key, run?.meta?.get(key) ?? ruleMeta?.get(key));
    if (key === 'preference.colorScheme' && direct === 'unknown') {
      return normalizePreferenceValue(
        key,
        run?.meta?.get('colorScheme') ?? ruleMeta?.get('colorScheme')
      );
    }
    return direct;
  }
  function samplePreferences(): undefined {
    if (!alive || !runtime || samplingPreferences) return undefined;
    const writes: Changes = new Map();
    for (const [key, handle] of preferences) {
      const next = readPreferenceValue(key, runtime);
      if (cells.get(handle) !== next) writes.set(handle, next);
    }
    if (!writes.size) return undefined;
    samplingPreferences = true;
    try {
      observeDelivery(dispatch(() => publish(writes, [])));
    } finally {
      samplingPreferences = false;
    }
    return undefined;
  }
  function make<T>(): T {
    ensureSetup('declarations');
    return createHandle({}) as T;
  }
  function claimExposeName(name: string): void {
    ensureSetup('expose');
    if (typeof name !== 'string' || !name)
      throw new TypeError('[Authoring] exposed name must be a non-empty string');
    if (exposedNames.has(name)) throw new Error(`[Authoring] duplicate exposed name: ${name}`);
    exposedNames.add(name);
  }
  function requireRootLayout(kind: string): void {
    if (
      rootSurface?.layout.kind === 'neutral' ||
      (rootSurface?.layout.kind === 'explicit' &&
        Object.entries(rootSurface.layout.targets).some(([target, token]) =>
          isNeutralRootSurfaceLayoutToken(target as RootSurfaceTarget, token)
        ))
    )
      throw new TypeError(`[RootSurface] ${kind} requires explicit non-neutral root layout.`);
  }
  function claimSingletonCap(kind: string): void {
    requireRootLayout(kind);
    ensureSetup(`view.${kind}`);
    if (declaredCaps.has(kind)) throw new Error(`[Authoring] duplicate capability: ${kind}`);
    declaredCaps.add(kind);
  }
  function claimNativeControl(kind: 'text-control' | 'image-view' | 'file-picker'): void {
    ensureSetup(`native.${kind}`);
    requireRootLayout(kind);
    if (nativeControlKind)
      throw new Error('[Authoring] a component may declare at most one native control');
    nativeControlKind = kind;
    declaredCaps.add(kind);
  }
  function linkBridgedState(handle: object, coreState: unknown, watchCore: boolean): void {
    if (watchCore && typeof statePort?.watch === 'function') {
      disposers.push(
        statePort.watch(coreState, (_ctx, ev) => {
          if (ev.type === 'next' && alive && !unchanged(cells.get(handle), ev.next)) {
            if (!unchanged(coreStateValue(coreState), ev.next)) return;
            observeDelivery(dispatch(() => publish(new Map([[handle, snapshot(ev.next)]]), [])));
          }
        })
      );
    }
    addSync(
      (read) => snapshot(read.get(handle as ReadHandle<unknown>)),
      (next) => setCoreState(coreState, next)
    );
  }
  function checkConstrainedStateValue(state: object, value: unknown): void {
    const entry = stateConstraints.get(state);
    if (!entry) return;
    if (Array.isArray(value)) {
      const err = numberListConstraintViolation(value, entry.spec);
      if (err) throw new RangeError(`[Authoring] state ${entry.name}: ${err}`);
      return;
    }
    if (typeof value === 'number') {
      if (hasNumberListOnlyConstraints(entry.spec)) {
        throw new TypeError(
          `[Authoring] state ${entry.name}: list constraints require a numeric list`
        );
      }
      const err = numberConstraintViolation(value, entry.spec);
      if (err) throw new RangeError(`[Authoring] state ${entry.name}: ${err}`);
      return;
    }
    throw new TypeError(
      `[Authoring] state ${entry.name}: constrained state requires a finite number or numeric list`
    );
  }
  function addSync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void {
    syncs.push({ compute, apply });
  }
  function isOwnedReadHandle(value: unknown): value is ReadHandle<unknown> {
    if (typeof value !== 'object' || value === null) return false;
    if (initializers.has(value) || derivations.has(value) || consumed.has(value)) return true;
    for (const entry of inputs.values()) if (entry.key === value) return true;
    for (const pref of preferences.values()) if (pref === value) return true;
    return focusFacts.some((fact) => fact.handle === value);
  }
  function projectAccessibleStateValue(key: AuthoringAccessibleStateKey, raw: unknown): unknown {
    const spec = AUTHORING_ACCESSIBLE_STATE_SPECS[key];
    const invalid = (expected: string): never => {
      throw new TypeError(
        `[Authoring] asAccessible().state(${JSON.stringify(key)}) requires ${expected}`
      );
    };
    if (spec.kind === 'boolean') {
      if (typeof raw !== 'boolean') invalid('a boolean value');
      return raw;
    }
    if (spec.kind === 'enum') {
      const allowEmpty = 'allowEmpty' in spec && spec.allowEmpty;
      if (
        typeof raw !== 'string' ||
        ((!allowEmpty || raw !== '') && !(spec.values as readonly string[]).includes(raw))
      ) {
        invalid(`one of: ${spec.values.join(', ')}`);
      }
      return raw;
    }
    if (spec.kind === 'bool-or-enum') {
      if (typeof raw === 'boolean') return raw ? 'true' : 'false';
      if (typeof raw === 'string' && (spec.values as readonly string[]).includes(raw)) return raw;
      invalid(`a boolean or one of: ${spec.values.join(', ')}`);
    }
    if (spec.kind === 'text') {
      if (typeof raw !== 'string') invalid('a string value');
      return raw;
    }
    if (typeof raw !== 'number') invalid('a number value');
    if (spec.kind === 'finite-number') return Number.isFinite(raw) ? String(raw) : '';
    return Number.isSafeInteger(raw) ? raw : 0;
  }
  function readView(
    writes?: Changes,
    valid: () => boolean = () => alive,
    track?: Set<object>
  ): ReadContext {
    const resolving = new Set<object>();
    const get = (key: object): unknown => {
      if (!valid()) throw new Error('[Authoring] expired read context');
      if (track) track.add(key);
      if (writes?.has(key)) return writes.get(key);
      if (cells.has(key)) return cells.get(key);
      const compute = derivations.get(key);
      if (!compute) throw new TypeError('[Authoring] foreign or uninitialized handle');
      if (resolving.has(key)) throw new Error('[Authoring] cyclic read');
      resolving.add(key);
      try {
        return compute(view);
      } finally {
        resolving.delete(key);
      }
    };
    const view: ReadContext = { get: get as ReadContext['get'] };
    return view;
  }
  function runSegment<A extends readonly unknown[], R>(
    shouldEmit: (() => boolean) | undefined,
    action: ActionHandle<A, R>,
    args: A
  ): Outcome {
    if (!alive) return { status: 'disposed' };
    const isLifecycleCleanup = cleanup.some((signal) => (signal as unknown) === action);
    const tx = segment();
    if (isLifecycleCleanup) lifecycleCleanupDepth++;
    try {
      return tx.publish(actions.get(action)(tx.run, ...args), shouldEmit);
    } finally {
      if (isLifecycleCleanup) lifecycleCleanupDepth--;
      tx.discard();
    }
  }
  function submitWithGuard<A extends readonly unknown[], R>(
    shouldEmit: (() => boolean) | undefined,
    action: ActionHandle<A, R>,
    ...args: A
  ) {
    return dispatch(() => runSegment(shouldEmit, action, args));
  }
  function submit<A extends readonly unknown[], R>(action: ActionHandle<A, R>, ...args: A) {
    return submitWithGuard(undefined, action, ...args);
  }
  function publish(
    writes: Changes,
    effects: Effect[],
    value?: unknown,
    initial = false,
    shouldEmit?: () => boolean
  ): Outcome {
    if (!alive) return { status: 'disposed' };
    let changed = initial;
    const changedKeys: object[] = [];
    for (const [key, next] of writes) {
      if (!unchanged(cells.get(key), next)) {
        changed = true;
        changedKeys.push(key);
      }
    }
    if (!changed) {
      if (shouldEmit) {
        return deliver(
          effects.map((effect) => () => {
            if (alive && shouldEmit()) effect();
          }),
          value
        );
      }
      return deliver(
        effects.map((effect) => () => {
          if (alive) effect();
        }),
        value
      );
    }
    // Evaluate every outward computation against the same tentative view. If any
    // read fails, no public field, observer baseline or provider has advanced.
    let preparing = true;
    const read = readView(writes, () => preparing);
    let projected: unknown[], provided: unknown[], watched: unknown[][], synced: unknown[];
    try {
      projected = projections.map((p) => snapshot(read.get(p.handle)));
      provided = providers.map((p) => snapshot(p.compute(read)));
      watched = observers.map((o) =>
        o.keys.map((key) => snapshot(read.get(key as ReadHandle<unknown>)))
      );
      synced = syncs.map((s) => s.compute(read));
    } finally {
      preparing = false;
    }
    for (const [key, next] of writes) cells.set(key, next);
    const inputChanged = Array.from(inputs.values()).some(({ key }) => changedKeys.includes(key));
    for (const [index, observer] of observers.entries()) {
      const next = watched[index]!;
      if (!initial && !unchanged(observer.last, next)) {
        // A focus fact can be fulfilled before the authored view has mounted. The
        // exposed fact updates at once, while authored reactions wait for the
        // mount so a pre-mount observation cannot leak across an unmount/remount.
        const focusObservation =
          !viewMounted && observer.keys.some((key) => coreFocusStates.has(key as object));
        if (focusObservation) {
          if (!deferredFocusObservers.includes(observer.signal))
            deferredFocusObservers.push(observer.signal);
        } else if (inputChanged) {
          reserve(() => runSegment<[], void>(undefined, observer.signal, []));
        } else {
          pendingObservers.push(observer.signal);
        }
      }
      observer.last = next;
    }
    const notifications: Effect[] = [];
    // An earlier notification may dispose this instance; its modules then take no more writes.
    const notifyModules = (effect: Effect) =>
      notifications.push(() => {
        if (alive) effect();
      });
    const effectItems = effects.map((effect) => () => {
      if (alive && (!shouldEmit || shouldEmit())) effect();
    });
    if (bridged) notifications.push(...effectItems);
    for (const [index, provider] of providers.entries()) {
      const next = provided[index];
      if (!unchanged(provider.current, next)) {
        provider.current = next;
        notifyModules(() => {
          if (!unchanged(provider.current, next)) return;
          runtime.context.update(provider.key, wrapProvidedContext(next));
        });
      }
    }
    for (const [index, entry] of syncs.entries()) {
      const next = synced[index];
      if (initial || !unchanged(entry.current, next)) {
        entry.current = next;
        notifyModules(() => (unchanged(entry.current, next) ? entry.apply(next) : undefined));
      }
    }
    for (const [index, projection] of projections.entries())
      projection.publish(projected[index], initial, notifications);
    const needsRender =
      !initial && (!hasRendered ? !bridged : changedKeys.some((key) => renderReads.has(key)));
    if (needsRender) notifyModules(() => runtime.update?.());
    if (!bridged) notifications.push(...effectItems);
    return deliver(notifications, value);
  }

  function segment() {
    const writes: Changes = new Map();
    const effects: Effect[] = [];
    let open = true;
    function check() {
      if (!open || !alive) throw new Error('[Authoring] expired action segment');
    }
    const stage = (effect: Effect) => {
      check();
      effects.push(effect);
    };
    const read = readView(writes, () => open && alive);
    // Only part commands depend on the initiating view. An earlier public
    // listener may synchronously detach and reattach the same instance.
    const generation = viewGeneration;
    const isCurrentView = () => alive && generation === viewGeneration;
    const stagePart = (effect: Effect) =>
      stage(() => {
        if (isCurrentView()) effect();
      });
    const anatomyOrder = createAnatomyOrder({
      getOrder: () => runtime?.anatomy?.order,
      isCleanup: () => lifecycleCleanupDepth > 0,
      claimedRoles,
      stage: stagePart,
      snapshot,
      check,
    });
    const run: ActionContext = {
      get: read.get,
      now() {
        check();
        return performance.now();
      },
      anatomy: Object.freeze({ order: anatomyOrder }),
      set(state, next) {
        check();
        if (!initializers.has(state)) throw new TypeError('[Authoring] expected an owned state');
        const nextValue = snapshot(next);
        checkConstrainedStateValue(state, nextValue);
        writes.set(state, nextValue);
      },
      emit(event, data) {
        check();
        const name = events.get(event);
        if (name === undefined) throw new TypeError('[Authoring] foreign event');
        if (data === undefined) {
          stage(() => runtime.expose.emit(name));
          return;
        }
        const payload = snapshot(data);
        stage(() => runtime.expose.emit(name, payload));
      },
      start(task, ...args) {
        groups.get(task).start(stage, snapshot(args) as typeof args);
      },
      cancel(task) {
        groups.get(task).cancel(stage);
      },
      focusSelf(options?: FocusRequestOptions) {
        check();
        if (!focusableDeclared) {
          throw new Error('[Authoring] run.focusSelf requires asFocusable()');
        }
        const opts = options !== undefined ? (snapshot(options) as FocusRequestOptions) : undefined;
        stage(() => {
          if (!focusDisabled) installedFocusable?.focusSelf(opts);
        });
      },
    };
    return {
      run,
      stagePart,
      check,
      publish(result?: unknown, shouldEmit?: () => boolean) {
        check();
        open = false;
        return publish(writes, effects, result, false, shouldEmit);
      },
      discard() {
        open = false;
      },
    };
  }
  function taskHost(): TaskHost {
    return {
      target: host?.target,
      enqueue(enter) {
        if (!isActive() && alive && invokeInCallbackScope) {
          invokeInCallbackScope(() => {});
        }
        enqueue(enter);
      },
      now: () => performance.now(),
      bind: host?.bind ?? (() => undefined),
      report:
        host?.onTaskError ??
        ((error) => {
          throw error;
        }),
      open() {
        const tx = segment();
        const openedEpoch = epoch;
        return {
          get: tx.run.get,
          set: tx.run.set,
          commit() {
            let out: ReturnType<typeof tx.publish> | undefined;
            const commit = () => {
              if (openedEpoch && (openedEpoch.signal.aborted || epoch !== openedEpoch)) {
                tx.discard();
                return;
              }
              out = tx.publish();
              if (out.status === 'committed' && dispatchDepth === 0) drainObservers();
            };
            // Task continuations resume from promise jobs outside the host callback,
            // but publishing a context provider requires runtime callback phase.
            if (invokeInCallbackScope) invokeInCallbackScope(commit);
            else commit();
            if (out) observeDelivery(out);
          },
          discard: tx.discard,
        };
      },
    };
  }
  function inputChanges(
    raw: Readonly<Record<string, unknown>>,
    resolved?: Readonly<Record<string, unknown>>
  ): Changes {
    const writes: Changes = new Map();
    for (const [name, input] of inputs) {
      const previous = cells.get(input.key);
      const next = inputValue(name, input.spec, raw, previous, resolved);
      writes.set(input.key, next);
      const pair = controlled.get(input.key);
      if (
        pair?.local &&
        previous &&
        (previous as { kind: string }).kind === 'present' &&
        (next as { kind: string }).kind === 'omitted'
      ) {
        const retained = (previous as { value: unknown }).value;
        checkConstrainedStateValue(pair.local, retained);
        writes.set(pair.local, retained);
      }
    }
    return writes;
  }
  function reportInputRejection(error: unknown): boolean {
    if (!(error instanceof InputRejection) || !host?.onInputRejection) return false;
    host.onInputRejection(error);
    return true;
  }
  function initialInputChanges(
    raw: Readonly<Record<string, unknown>>,
    resolved?: Readonly<Record<string, unknown>>
  ): Changes {
    // Mount recovery may only commit spec-valid typed cells (C-COMPILER-AUTHORING-0001-PROPS):
    // null and undefined are never values in this surface. Decode omitted raw keys against
    // the host-resolved snapshot first so valid host values survive, and retry without
    // resolved when strict inputValue rejects that snapshot (constraint violation or lone
    // surrogate) so declared defaults or omitted Presence apply. A non-optional field with
    // no valid fallback throws InputRejection here; onCreated then fails mount strictly
    // rather than reporting recovery or publishing unrepresentable cells.
    const writes: Changes = new Map();
    for (const [name, input] of inputs) {
      const spec = input.spec;
      let next: unknown;
      try {
        next = inputValue(name, spec, {}, undefined, resolved);
      } catch (error) {
        if (!(error instanceof InputRejection)) throw error;
      }
      if (next === null || next === undefined) {
        next = inputValue(name, spec, {}, undefined);
      }
      if (next === null || next === undefined) {
        throw new InputRejection(name, `expected ${spec.type}`);
      }
      const nextKind =
        typeof next === 'object' && next !== null && 'kind' in next ? next.kind : undefined;
      if (
        'optional' in spec &&
        spec.optional &&
        spec.controlMode === 'fixed-instance' &&
        nextKind !== (Object.hasOwn(raw, name) ? 'present' : 'omitted')
      ) {
        // fixed-instance mode is selected by raw presence at instance creation; an omitted
        // fallback for a present-at-creation key would silently switch control mode.
        throw new InputRejection(name, 'mount fallback changes fixed-instance control mode');
      }
      writes.set(input.key, next);
    }
    return writes;
  }
  function consumeContext<T>(
    key: ContextKey<T>,
    optional: boolean,
    op: string
  ): ConsumedContext<T> {
    ensureSetup(op);
    assertContextKey(key, op);
    const field = make<ConsumedContext<T>>();
    consumed.set(field, { key, optional });
    const off = def.context.trySubscribeAncestor(key, (run) => {
      if (!alive) return;
      const next = optional ? consumeOptionalValue(key, run) : consumeRequired(key, run);
      observeDelivery(dispatch(() => publish(new Map([[field, next]]), [])));
    });
    if (typeof off === 'function') disposers.push(off);
    return field;
  }
  function consumeRequired(key: HostKey, run: RunHandle<PropsBaseType>) {
    const next = providedContextValue(run.context.tryReadAncestor(key));
    if (next === CONTEXT_MISSING)
      throw new Error(
        `[Authoring] required Context unavailable: ${key.debugName} (provider missing)`
      );
    return snapshot(next);
  }
  function consumeOptionalValue(key: HostKey, run: RunHandle<PropsBaseType>) {
    const next = providedContextValue(run.context.tryReadAncestor(key));
    if (next === CONTEXT_MISSING) return OPTION_NONE;
    return Object.freeze({ kind: 'some' as const, value: snapshot(next) });
  }
  function syncConsumed(run: RunHandle<PropsBaseType>) {
    if (!alive || !consumed.size) return;
    const writes: Changes = new Map();
    for (const [field, entry] of consumed) {
      writes.set(
        field,
        entry.optional ? consumeOptionalValue(entry.key, run) : consumeRequired(entry.key, run)
      );
    }
    observeDelivery(dispatch(() => publish(writes, [])));
  }
  function listen(
    eventType: string,
    action: ActionHandle<any, any>,
    response?: InputResponse<any>,
    sourceName = ownerName
  ) {
    const impl = actions.get(action);
    const isPointer = eventType.startsWith('pointer.');
    const isKey = eventType === 'key.down' || eventType === 'key.up';
    const isPressCommit = eventType === 'press.commit';
    return (_run: RunHandle<PropsBaseType>, ev: unknown) => {
      const factArgs = isPointer
        ? [normalizePointerFacts(ev)]
        : isKey
          ? [normalizeKeyFacts(ev)]
          : isPressCommit
            ? [normalizePressCommitFacts(ev)]
            : [];
      if (response?.preventDefault && alive) {
        let reading = true;
        const read = readView(undefined, () => reading && alive);
        try {
          const shouldPrevent = (
            response.preventDefault as (r: InputReadContext, ...a: unknown[]) => boolean
          )(read as InputReadContext, ...factArgs);
          if (shouldPrevent) {
            const raw = ev as {
              preventDefault?: () => void;
              detail?: { preventDefault?: () => void };
              control?: {
                preventDefault?: () => void;
                requestDefaultActionPrevention?: (options?: {
                  reason?: string;
                  source?: string;
                }) => void;
              };
            } | null;
            if (raw?.control?.requestDefaultActionPrevention) {
              raw.control.requestDefaultActionPrevention({
                reason: `${eventType}.prevent-default`,
                source: sourceName,
              });
            } else {
              raw?.control?.preventDefault?.();
              raw?.preventDefault?.();
              raw?.detail?.preventDefault?.();
            }
          }
        } finally {
          reading = false;
        }
      }
      const args = impl.length > 1 ? factArgs : [];
      observeDelivery(submit(action, ...args));
    };
  }

  function installFocusScope(options: FocusScopeOptions): void {
    claimSingletonCap('focusScope');
    layerOf('focusScope').focusScope(options);
  }

  function installFocusRoving(options: FocusRovingOptions = {}): FocusRoving {
    ensureSetup('view.focusRoving');
    claimSingletonCap('focusRoving');
    const roving = (facades.focus as FocusRuntimeFacade | undefined)?.getRoving();
    const orientation = options.orientation;
    const loop = options.loop;
    const orientationHandle =
      typeof orientation === 'object' && orientation !== null && isCoreHandle(orientation);
    const loopHandle = typeof loop === 'object' && loop !== null && isCoreHandle(loop);
    if (roving) {
      const initial: FocusRovingConfigPatch = {
        ...(options.navigation !== undefined ? { navigation: options.navigation } : {}),
        ...(options.entry !== undefined ? { entry: options.entry } : {}),
        ...(!orientationHandle && orientation !== undefined
          ? {
              orientation: orientation as 'vertical' | 'horizontal' | 'both',
            }
          : {}),
        ...(!loopHandle && loop !== undefined ? { loop: Boolean(loop) } : {}),
        ...(options.selectOnFocus !== undefined && !isCoreHandle(options.selectOnFocus)
          ? { selectOnFocus: Boolean(options.selectOnFocus) }
          : {}),
      };
      roving.configure(initial);
      if (orientationHandle) {
        addSync(
          (read) => String(resolveInput(read, orientation as ReadHandle<unknown>)),
          (next) =>
            roving.setOrientation(next as Exclude<FocusRovingConfigPatch['orientation'], undefined>)
        );
      }
      if (loopHandle) {
        addSync(
          (read) => Boolean(resolveInput(read, loop as ReadHandle<unknown>)),
          (next) => roving.setLoop(Boolean(next))
        );
      }
    }
    return Object.freeze({
      focusFirst: () => roving?.focusFirst(),
      focusLast: () => roving?.focusLast(),
      focusNext: () => roving?.focusNext(),
      focusPrev: () => roving?.focusPrev(),
      focusSelected: () => roving?.focusSelected(),
      configure(next: FocusRovingOptions) {
        if (!next) throw new TypeError('[Authoring] focusRoving.configure requires options');
        roving?.configure(next as FocusRovingConfigPatch);
      },
    });
  }

  function installFocusable(): Focusable {
    ensureSetup('asFocusable');
    requireRootLayout('focus');
    focusableDeclared = true;
    const focusable = (facades.focus as FocusRuntimeFacade | undefined)?.getFocusable();
    installedFocusable = focusable;
    const focused = make<Focusable['focused']>();
    const focusVisible = make<Focusable['focusVisible']>();
    const focusSelf = make<Focusable['focusSelf']>();
    const blurSelf = make<Focusable['blurSelf']>();
    if (focusable) {
      coreFocusStates.set(focused, focusable.focused);
      coreFocusStates.set(focusVisible, focusable.focusVisible);
    }
    focusFacts.push(
      { handle: focused, read: () => Boolean(focusable?.focused.get()) },
      { handle: focusVisible, read: () => Boolean(focusable?.focusVisible.get()) }
    );
    if (focusable) {
      const offFocused = focusable.focused.watch((_run, ev) => {
        if (ev.type === 'next' && alive)
          observeDelivery(dispatch(() => publish(new Map([[focused, Boolean(ev.next)]]), [])));
      });
      const offVisible = focusable.focusVisible.watch((_run, ev) => {
        if (ev.type === 'next' && alive)
          observeDelivery(dispatch(() => publish(new Map([[focusVisible, Boolean(ev.next)]]), [])));
      });
      disposers.push(offFocused, offVisible);
    }
    commands.set(focusSelf, (options?: unknown) => {
      focusable?.focusSelf(options as FocusRequestOptions | undefined);
    });
    commands.set(blurSelf, () => {
      focusable?.blur();
    });
    let navParticipation: 'auto' | 'none' = 'auto';
    let rovingConfigured = false;
    let rovingSelected: boolean | undefined;
    let rovingActive: boolean | undefined;
    const applyRoving = () => {
      if (!focusable) return;
      if (!rovingConfigured) {
        focusable.setNavParticipation(navParticipation);
        return;
      }
      const participates =
        (rovingActive !== undefined ? rovingActive : Boolean(rovingSelected)) && !focusDisabled;
      focusable.setNavParticipation(navParticipation === 'auto' && participates ? 'auto' : 'none');
      focusable.setRovingStatus({
        selected: rovingSelected,
        active: rovingActive !== undefined ? participates : undefined,
      });
    };
    return Object.freeze({
      focused,
      focusVisible,
      focusSelf,
      blurSelf,
      configure(options: {
        disabled?: boolean | ReadHandle<boolean>;
        navParticipation?: 'auto' | 'none' | ReadHandle<'auto' | 'none'>;
      }) {
        ensureSetup('asFocusable.configure');
        if (
          !options ||
          (options.disabled === undefined && options.navParticipation === undefined) ||
          Object.keys(options).some((key) => key !== 'disabled' && key !== 'navParticipation')
        )
          throw new TypeError(
            '[Authoring] asFocusable().configure requires disabled or navParticipation'
          );
        addSync(
          (read) => ({
            ...(options.disabled === undefined
              ? {}
              : { disabled: Boolean(resolveInput(read, options.disabled)) }),
            ...(options.navParticipation === undefined
              ? {}
              : { navParticipation: resolveInput(read, options.navParticipation) }),
          }),
          (value) => {
            const patch = value as { disabled?: boolean; navParticipation?: unknown };
            if (patch.navParticipation !== undefined) {
              if (patch.navParticipation !== 'auto' && patch.navParticipation !== 'none')
                throw new TypeError('[Authoring] focus navParticipation must be auto or none');
              navParticipation = patch.navParticipation;
            }
            if (patch.disabled !== undefined) {
              focusDisabled = patch.disabled;
              focusable?.setDisabled(focusDisabled);
            }
            applyRoving();
          }
        );
      },
      roving(options: {
        selected?: boolean | ReadHandle<boolean>;
        active?: boolean | ReadHandle<boolean>;
      }) {
        ensureSetup('asFocusable.roving');
        if (!options || (options.selected === undefined && options.active === undefined))
          throw new TypeError('[Authoring] asFocusable().roving requires selected or active');
        rovingConfigured = true;
        focusable?.setNavParticipation('none');
        if (options.selected !== undefined) {
          addSync(
            (read) => Boolean(resolveInput(read, options.selected!)),
            (next) => {
              rovingSelected = Boolean(next);
              applyRoving();
            }
          );
        }
        if (options.active !== undefined) {
          addSync(
            (read) => Boolean(resolveInput(read, options.active!)),
            (next) => {
              rovingActive = Boolean(next);
              applyRoving();
            }
          );
        }
      },
    });
  }

  function installAccessible(): Accessible {
    ensureSetup('asAccessible');
    requireRootLayout('accessible');
    const a11y = facades.a11y as AccessibleHandle | undefined;
    const validateRole = (raw: unknown, allowEmpty: boolean): AuthoringAccessibleRoleValue => {
      if (
        typeof raw !== 'string' ||
        ((!allowEmpty || raw !== '') &&
          !(AUTHORING_ACCESSIBLE_ROLES as readonly string[]).includes(raw))
      ) {
        throw new TypeError(
          `[Authoring] asAccessible().role requires a valid WAI-ARIA role: ${String(raw)}`
        );
      }
      return raw as AuthoringAccessibleRoleValue;
    };
    const bridgeA11yString = (value: string | ReadHandle<string>, prefix: string) => {
      if (typeof value === 'string') return value;
      if (!a11y || !def.state?.string) return '';
      const bridge = def.state.string(`__authoring_a11y_${prefix}_${bridgeSeq++}`, '');
      addSync(
        (read) => String(resolveInput(read, value)),
        (next) => {
          setCoreState(bridge, String(next));
        }
      );
      return bridge;
    };
    return Object.freeze({
      role(value: AccessibleRole | ReadHandle<AccessibleRoleValue>) {
        ensureSetup('asAccessible.role');
        if (declaredAccessibleRole) {
          throw new Error('[Authoring] duplicate asAccessible().role declaration');
        }
        if (typeof value === 'string') {
          const valid = validateRole(value, false);
          declaredAccessibleRole = true;
          a11y?.role(valid);
          return;
        }
        if (!isOwnedReadHandle(value)) {
          throw new TypeError(
            '[Authoring] asAccessible().role requires a valid WAI-ARIA role or owned read handle'
          );
        }
        declaredAccessibleRole = true;
        const compute = (read: ReadContext) => validateRole(read.get(value), true);
        if (a11y && def.state?.string) {
          const bridge = def.state.string(`__authoring_a11y_role_${bridgeSeq++}`, '');
          a11y.role(bridge);
          addSync(compute, (next) => {
            setCoreState(bridge, next);
          });
          return;
        }
        addSync(compute, () => undefined);
      },
      nameFromContent() {
        ensureSetup('asAccessible.nameFromContent');
        a11y?.nameFromContent();
      },
      name(value: string | ReadHandle<string>) {
        ensureSetup('asAccessible.name');
        if (typeof value === 'string') {
          a11y?.name(value);
          return;
        }
        if (a11y && typeof def.state.string === 'function')
          a11y.name(bridgeA11yString(value, 'name'));
      },
      part<R extends PartRoles>(
        family: AnatomyFamily<R>,
        declaration: { key: string | ReadHandle<string> }
      ) {
        ensureSetup('asAccessible.part');
        a11y?.part(family, {
          key: bridgeA11yString(declaration.key, 'part'),
        });
      },
      relation<R extends PartRoles>(
        key: string,
        spec: {
          target:
            | string
            | ReadHandle<string>
            | (A11yPartRelationTarget & {
                family: AnatomyFamily<R>;
                key: string | ReadHandle<string>;
              });
          mode?: 'replace' | 'append';
        }
      ) {
        ensureSetup('asAccessible.relation');
        const target = spec.target;
        if (
          typeof target === 'object' &&
          target !== null &&
          'kind' in target &&
          target.kind === 'part'
        ) {
          a11y?.relation(key, {
            target: {
              kind: 'part',
              family: target.family,
              role: target.role,
              key: bridgeA11yString(target.key, 'relation'),
            },
            mode: spec.mode,
          });
          return;
        }
        a11y?.relation(key, {
          target: bridgeA11yString(target as string | ReadHandle<string>, 'relation'),
          mode: spec.mode,
        });
      },
      state(key: AccessibleStateKey, value: ReadHandle<unknown>) {
        ensureSetup('asAccessible.state');
        if (typeof key !== 'string' || !Object.hasOwn(AUTHORING_ACCESSIBLE_STATE_SPECS, key)) {
          throw new TypeError(`[Authoring] unsupported asAccessible().state key: ${String(key)}`);
        }
        const stateKey = key as AuthoringAccessibleStateKey;
        if (declaredAccessibleStates.has(stateKey)) {
          throw new Error(`[Authoring] duplicate asAccessible().state key: ${stateKey}`);
        }
        if (!isOwnedReadHandle(value)) {
          throw new TypeError(
            `[Authoring] asAccessible().state(${JSON.stringify(stateKey)}) requires an owned read handle`
          );
        }
        declaredAccessibleStates.add(stateKey);
        const spec = AUTHORING_ACCESSIBLE_STATE_SPECS[stateKey];
        const compute = (read: ReadContext) =>
          projectAccessibleStateValue(stateKey, read.get(value));
        if (spec.kind === 'boolean') {
          if (a11y && def.state?.bool) {
            const bridge = def.state.bool(`__authoring_a11y_${stateKey}_${bridgeSeq++}`, false);
            a11y.state(stateKey, bridge);
            addSync(compute, (next) => {
              setCoreState(bridge, next);
            });
            return;
          }
        } else if (spec.kind === 'enum' || spec.kind === 'bool-or-enum') {
          if (a11y && def.state?.string) {
            const allowEmpty = spec.kind === 'enum' && 'allowEmpty' in spec && spec.allowEmpty;
            const fallback = allowEmpty ? '' : spec.kind === 'enum' ? spec.values[0] : 'false';
            const options = allowEmpty ? [...spec.values, ''] : [...spec.values];
            const bridge = def.state.string(
              `__authoring_a11y_${stateKey}_${bridgeSeq++}`,
              fallback,
              { options }
            );
            a11y.state(stateKey, bridge);
            addSync(compute, (next) => {
              setCoreState(bridge, next);
            });
            return;
          }
        } else if (spec.kind === 'text' || spec.kind === 'finite-number') {
          if (a11y && def.state?.string) {
            const bridge = def.state.string(`__authoring_a11y_${stateKey}_${bridgeSeq++}`, '');
            a11y.state(stateKey, bridge);
            addSync(compute, (next) => {
              setCoreState(bridge, next);
            });
            return;
          }
        } else if (a11y && def.state?.numberDiscrete) {
          const bridge = def.state.numberDiscrete(`__authoring_a11y_${stateKey}_${bridgeSeq++}`, 0);
          a11y.state(stateKey, bridge);
          addSync(compute, (next) => {
            setCoreState(bridge, next);
          });
          return;
        }
        addSync(compute, () => undefined);
      },
      tree(options: { hidden: boolean | ReadHandle<boolean> }) {
        ensureSetup('asAccessible.tree');
        if (declaredAccessibleTree) {
          throw new Error('[Authoring] duplicate asAccessible().tree declaration');
        }
        if (
          !options ||
          typeof options !== 'object' ||
          (typeof options.hidden !== 'boolean' && !isOwnedReadHandle(options.hidden))
        ) {
          throw new TypeError(
            '[Authoring] asAccessible().tree requires { hidden } as a boolean or owned read handle'
          );
        }
        declaredAccessibleTree = true;
        const compute = (read: ReadContext) => {
          const resolved = resolveInput(read, options.hidden);
          if (typeof resolved !== 'boolean') {
            throw new TypeError(
              '[Authoring] asAccessible().tree({ hidden }) requires a boolean value'
            );
          }
          return resolved;
        };
        if (typeof options.hidden === 'boolean') {
          a11y?.tree({ hidden: options.hidden });
          return;
        }
        if (a11y && typeof def.state?.bool === 'function') {
          const bridge = def.state.bool(`__authoring_a11y_tree_hidden_${bridgeSeq++}`, false);
          a11y.tree({ hidden: bridge });
          addSync(compute, (next) => {
            setCoreState(bridge, Boolean(next));
          });
          return;
        }
        addSync(compute, () => undefined);
      },
      action(key: 'activate', actionHandle: ActionHandle<[], void>) {
        ensureSetup('asAccessible.action');
        if (key !== 'activate')
          throw new TypeError('[Authoring] asAccessible().action requires activate');
        actions.get(actionHandle);
        const eventName = events.size >= 1 ? [...events.values()][0] : undefined;
        a11y?.action('activate', eventName ? { event: eventName } : {});
      },
    });
  }

  function installTrigger(): void {
    ensureSetup('asTrigger');
    requireRootLayout('trigger');
    activeContext?.rt?.register?.('asTrigger', { privileged: true, mode: 'once' });
    (facades['as-trigger'] as TriggerRuntimeFacade | undefined)?.apply();
  }

  function installControlLabel(): ControlLabel {
    ensureSetup('asControlLabel');
    requireRootLayout('control-label');
    const facade = facades['control-label'] as ControlLabelFacade | undefined;
    return Object.freeze({
      label(options: {
        naming: boolean | ReadHandle<boolean>;
        activation: boolean | ReadHandle<boolean>;
      }) {
        ensureSetup('asControlLabel.label');
        if (declaredControlLabel) {
          throw new Error('[Authoring] duplicate asControlLabel().label declaration');
        }
        if (
          !options ||
          (typeof options.naming !== 'boolean' && !isOwnedReadHandle(options.naming)) ||
          (typeof options.activation !== 'boolean' && !isOwnedReadHandle(options.activation))
        )
          throw new TypeError(
            '[Authoring] asControlLabel().label requires boolean or owned read handle naming and activation'
          );
        declaredControlLabel = true;
        const validateBool = (field: 'naming' | 'activation', raw: unknown): boolean => {
          if (typeof raw !== 'boolean') {
            throw new TypeError(
              `[Authoring] asControlLabel().label ${field} requires a boolean value`
            );
          }
          return raw;
        };
        const compute = (read: ReadContext) => ({
          naming: validateBool('naming', resolveInput(read, options.naming)),
          activation: validateBool('activation', resolveInput(read, options.activation)),
        });
        const handle = facade?.label();
        if (handle) {
          addSync(compute, (next) => {
            const resolved = next as { naming: boolean; activation: boolean };
            handle.sync({ naming: resolved.naming, activation: resolved.activation });
          });
        } else {
          addSync(compute, () => undefined);
        }
      },
      target(actionHandle: ActionHandle<[], void>) {
        ensureSetup('asControlLabel.target');
        actions.get(actionHandle);
        facade?.target((_run, request) => {
          const isCurrent = () =>
            !focusDisabled &&
            !(request && typeof request.isCurrent === 'function' && !request.isCurrent());
          if (!isCurrent()) return;
          if (installedFocusable && !focusDisabled) {
            installedFocusable.focusSelf({
              reason: request?.source === 'pointer' ? 'pointer' : 'programmatic',
            });
          }
          if (!isCurrent()) return;
          observeDelivery(submitWithGuard(isCurrent, actionHandle));
        });
      },
    });
  }

  let layer: AuthoringLayer | undefined;
  // Only the overlay module knows how to run a layer, so a part without one does not carry it.
  const layerOf = (input: keyof AuthoringLayer): AuthoringLayer => {
    if (layer) return layer;
    const overlay = facades.overlay as OverlayRuntimeFacade | undefined;
    if (!overlay) throw new TypeError(`[Authoring] view.${input} needs the overlay module`);
    return (layer = overlay.createLayer({
      def,
      focus: facades.focus as FocusRuntimeFacade | undefined,
      motionSettled: (done) => motionSettled(facades.feedback, done),
      hasRole: (family, role) => Object.hasOwn(getAnatomyRoles(family as never) ?? {}, role),
      resolve: resolveInput as never,
      read: () => readView(),
      sync: addSync,
      preference: (key) => definition.meta.preference(key),
      run: () => runtime,
      deliver: (action, value) => observeDelivery(submit(action, value)),
    }));
  };
  let decorations: Set<OwnedDecorationTarget> | undefined;
  const ownedDecoration = (target: OwnedDecorationTarget | undefined) => {
    if (!target || !decorations?.has(target) || (!declaring && !alive))
      throw new TypeError('[Authoring] expected a live decoration owned by this instance');
    return target;
  };
  const definition: Definition = {
    declareDecoration() {
      ensureSetup('declareDecoration');
      const target = def.feedback.style.declareDecoration();
      (decorations ??= new Set()).add(target);
      return target;
    },
    view: {
      overlay(options) {
        claimSingletonCap('overlay');
        if (!options || options.open === undefined)
          throw new TypeError('[Authoring] view.overlay requires open');
        if (options.family !== undefined && !getAnatomyRoles(options.family))
          throw new TypeError('[Authoring] view.overlay family must come from createAnatomyFamily');
        layerOf('overlay').overlay(options as Parameters<ViewDefinition['overlay']>[0]);
      },
      positioning(options) {
        claimSingletonCap('positioning');
        if (!options) throw new TypeError('[Authoring] view.positioning requires options');
        if ((options.x !== undefined) !== (options.y !== undefined))
          throw new TypeError('[Authoring] view.positioning requires x and y together');
        if (options.onSample !== undefined) actions.get(options.onSample);
        layerOf('positioning').positioning(options);
      },
      boundary(options) {
        claimSingletonCap('boundary');
        if (!options || options.onDismiss === undefined)
          throw new TypeError('[Authoring] view.boundary requires onDismiss');
        actions.get(options.onDismiss);
        layerOf('boundary').boundary(options);
      },
      focusScope(options) {
        installFocusScope(options);
      },
      focusRoving(options) {
        return installFocusRoving(options);
      },
      focusEntry(options = {}) {
        claimSingletonCap('focusEntry');
        const entry = (facades.focus as FocusRuntimeFacade | undefined)?.getEntry();
        if (!entry) return;
        const disabledHandle =
          options.disabled !== undefined &&
          typeof options.disabled === 'object' &&
          options.disabled !== null &&
          isCoreHandle(options.disabled);
        entry.configure({
          ...(options.strategy !== undefined ? { strategy: options.strategy } : {}),
          ...(options.fallback !== undefined ? { fallback: options.fallback } : {}),
          disabled:
            !disabledHandle && options.disabled !== undefined ? Boolean(options.disabled) : true,
        });
        if (options.disabled !== undefined) {
          addSync(
            (read) => Boolean(resolveInput(read, options.disabled!)),
            (disabled) => entry.setDisabled(Boolean(disabled))
          );
        }
      },
      geometry(options) {
        claimSingletonCap('geometry');
        if (!options || options.revision === undefined)
          throw new TypeError('[Authoring] view.geometry requires revision');
        if (options.onSample !== undefined) actions.get(options.onSample);
      },
      axis(options) {
        claimSingletonCap('axis');
        if (
          !options ||
          (typeof options.mode === 'string'
            ? !['horizontal', 'vertical', 'both'].includes(options.mode)
            : !options.mode) ||
          options.onSample === undefined
        )
          throw new TypeError('[Authoring] view.axis requires mode and onSample');
        if (options.family !== undefined && !getAnatomyRoles(options.family))
          throw new TypeError('[Authoring] view.axis family must come from createAnatomyFamily');
        actions.get(options.onSample);
        const axis = (facades['axis-input'] as AxisRuntimeFacade | undefined)?.declare();
        if (!axis) return;
        if (options.family) {
          axis.configure({
            anatomy: options.family,
            inputRole: options.inputRole ?? 'root',
            geometryRole: options.geometryRole ?? 'root',
            ...(options.travelRole !== undefined ? { travelRole: options.travelRole } : {}),
          });
        }
        // The axis of the configuration in force, which is also the axis of its samples.
        let horizontal = options.mode !== 'vertical';
        let axisSessionEpoch = 0;
        axis.on((_run, sample) => {
          if (!alive) return;
          if (sample.phase === 'start' || sample.phase === 'cancel') axisSessionEpoch++;
          const isCancel = sample.phase === 'cancel';
          const normalized = Object.freeze({
            generation: 0,
            revision: 0,
            phase: sample.phase,
            reason: isCancel ? sample.reason : '',
            ratioX: !isCancel && horizontal ? sample.position : 0,
            ratioY: !isCancel && !horizontal ? sample.position : 0,
            deltaX: !isCancel && horizontal ? sample.delta : 0,
            deltaY: !isCancel && !horizontal ? sample.delta : 0,
            totalX: !isCancel && horizontal ? sample.totalDelta : 0,
            totalY: !isCancel && !horizontal ? sample.totalDelta : 0,
          });
          if (sample.phase === 'end') {
            const sessionAtEnd = axisSessionEpoch;
            observeDelivery(
              submitWithGuard(() => sessionAtEnd === axisSessionEpoch, options.onSample, normalized)
            );
            return;
          }
          observeDelivery(submit(options.onSample, normalized));
        });
        let lastEpoch: number | undefined;
        addSync(
          (read) => ({
            axis: (resolveInput(read, options.mode) === 'vertical' ? 'vertical' : 'horizontal') as
              | 'horizontal'
              | 'vertical',
            direction: (options.direction === undefined
              ? 'ltr'
              : resolveInput(read, options.direction)) as 'ltr' | 'rtl',
            activation: options.activation ?? 'immediate',
            contactBasis: options.contactBasis ?? 'preserve-start',
            disabled:
              options.disabled === undefined
                ? false
                : Boolean(resolveInput(read, options.disabled)),
            readOnly:
              options.readOnly === undefined
                ? false
                : Boolean(resolveInput(read, options.readOnly)),
            reverse:
              options.reverse === undefined ? false : Boolean(resolveInput(read, options.reverse)),
            epoch: options.epoch === undefined ? 0 : Number(resolveInput(read, options.epoch)),
          }),
          (next) => {
            const cfg = next as {
              axis: 'horizontal' | 'vertical';
              direction: 'ltr' | 'rtl';
              activation: 'immediate' | 'directional';
              contactBasis: 'preserve-start' | 'cancel-on-extent-change';
              disabled: boolean;
              readOnly: boolean;
              reverse: boolean;
              epoch: number;
            };
            const epochChanged = lastEpoch !== undefined && cfg.epoch !== lastEpoch;
            lastEpoch = cfg.epoch;
            if (epochChanged) axis.sync({ disabled: true });
            const nextHorizontal = cfg.axis === 'horizontal';
            if (nextHorizontal !== horizontal) {
              // A gesture on the old axis ends before samples describe the new one.
              axis.sync({ disabled: true });
              horizontal = nextHorizontal;
            }
            axis.sync({
              axis: cfg.axis,
              direction: cfg.direction,
              activation: cfg.activation,
              contactBasis: cfg.contactBasis,
              disabled: !alive || cfg.disabled,
              readOnly: cfg.readOnly,
              reverse: cfg.reverse,
            });
          }
        );
      },
      scroll(options) {
        claimSingletonCap('scroll');
        if (options?.onSample !== undefined) actions.get(options.onSample);
        const surface = (facades.scroll as ScrollRuntimeFacade | undefined)?.getSurface();
        if (surface && options?.mode) surface.configure({ axes: options.mode });
      },
      window(options) {
        claimSingletonCap('window');
        if (!options || !isCoreHandle(options.keys) || options.itemExtent === undefined)
          throw new TypeError('[Authoring] view.window requires keys and itemExtent');
        if (options.onSample !== undefined) actions.get(options.onSample);
      },
      presence(options) {
        claimSingletonCap('presence');
        if (!options || options.present === undefined)
          throw new TypeError('[Authoring] view.presence requires present');
        if (options.onSample !== undefined) actions.get(options.onSample);
        layerOf('presence').presence(options);
      },
      material(options) {
        claimSingletonCap('material');
        if (!options || !options.source)
          throw new TypeError('[Authoring] view.material requires source');
        if (options.onSample !== undefined) actions.get(options.onSample);
        const slot = snapshotMaterialSlot({
          version: 2,
          shape: { kind: 'rounded-rect', geometry: 'style' },
          source: options.source,
          fallback: { fill: 'style', foreground: 'style' },
          ...(options.content !== undefined ? { content: options.content } : {}),
        });
        def.feedback?.material?.declare?.(slot);
      },
      hitParticipation(options) {
        claimSingletonCap('hitParticipation');
        if (!options || options.mode === undefined)
          throw new TypeError('[Authoring] view.hitParticipation requires mode');
        const validateMode = (value: unknown): AuthoringHitParticipationMode => {
          if (
            typeof value !== 'string' ||
            !(AUTHORING_HIT_PARTICIPATION_MODES as readonly string[]).includes(value)
          ) {
            throw new TypeError(`[Authoring] invalid view.hitParticipation mode: ${String(value)}`);
          }
          return value as AuthoringHitParticipationMode;
        };
        if (typeof options.mode === 'string') validateMode(options.mode);
        else if (!isCoreHandle(options.mode))
          throw new TypeError(
            `[Authoring] invalid view.hitParticipation mode: ${String(options.mode)}`
          );
        const hit = (
          facades['hit-participation'] as HitParticipationRuntimeFacade | undefined
        )?.getHitParticipation();
        let releaseRegion: (() => void) | undefined;
        disposers.push(() => {
          releaseRegion?.();
          releaseRegion = undefined;
        });
        addSync(
          (read) => validateMode(resolveInput(read, options.mode)),
          (mode) => {
            if (!hit) return;
            releaseRegion?.();
            releaseRegion = hit.registerSelfRegion({ mode: mode as AuthoringHitParticipationMode });
          }
        );
      },
      motion(options) {
        claimSingletonCap('motion');
        declareMotion(options, facades.feedback, resolveInput, addSync);
      },
    },
    native: {
      textControl(options) {
        claimNativeControl('text-control');
        if (!options || (options.lineMode !== 'single' && options.lineMode !== 'multiline'))
          throw new TypeError('[Authoring] native.textControl requires lineMode');
        if (
          options.lineMode === 'single' &&
          (options.rows !== undefined || options.cols !== undefined || options.wrap !== undefined)
        ) {
          throw new TypeError(
            '[Authoring] native.textControl rows/cols/wrap require lineMode "multiline"'
          );
        }
        textControlMultiline = options.lineMode === 'multiline';
        if (options.onEdit !== undefined) actions.get(options.onEdit);
        const resetValue = make<Handle<'text-reset'>>();
        const handle = (facades['text-control'] as TextControlRuntimeFacade | undefined)?.declare();
        commands.set(resetValue, (next?: unknown) => {
          if (!handle) return false;
          if (next !== undefined && typeof next !== 'string') return false;
          const accepted = handle.resetValue(next);
          if (options.onEdit && alive) {
            const snap = handle.snapshot();
            if (snap)
              observeDelivery(
                submit(
                  options.onEdit,
                  Object.freeze({
                    type: 'reset' as const,
                    value: snap.value,
                    composing: snap.composing,
                    data: Object.freeze({ kind: 'none' as const }),
                    inputType: Object.freeze({ kind: 'none' as const }),
                    selection: snap.selection
                      ? Object.freeze({
                          kind: 'some' as const,
                          value: Object.freeze({ ...snap.selection }),
                        })
                      : Object.freeze({ kind: 'none' as const }),
                  })
                )
              );
          }
          return accepted;
        });
        if (!handle) return Object.freeze({ resetValue });
        if (options.onEdit) {
          const onEdit = options.onEdit;
          const eventTypes: TextControlEvent['type'][] = [
            'input',
            'change',
            'compositionstart',
            'compositionupdate',
            'compositionend',
            'selectionchange',
          ];
          // TextControlModuleImpl.off() enforces setup-phase execution; module dispose clears listeners.
          for (const type of eventTypes) {
            handle.on(type, (_run, event) => {
              if (alive) observeDelivery(submit(onEdit, normalizeTextEditFacts(event)));
            });
          }
        }
        addSync(
          (read) => {
            const val = options.value ? read.get(options.value) : undefined;
            const patch: Record<string, unknown> = val
              ? val.kind === 'present'
                ? { valueMode: 'controlled', value: val.value }
                : { valueMode: 'uncontrolled' }
              : {};
            for (const [key, mode] of TEXT_CONTROL_SYNC_FIELDS) {
              const raw = (options as Record<string, unknown>)[key];
              if (raw === undefined) continue;
              if (mode === 0) patch[key] = String(resolveInput(read, raw));
              else if (mode === 1) patch[key] = Boolean(resolveInput(read, raw));
              else if (mode === 2) patch[key] = Number(resolveInput(read, raw));
              else if (mode === 3) patch[key] = String(resolveInput(read, raw)) || undefined;
              else if (options.lineMode === 'multiline') {
                if (mode === 4) patch[key] = Number(resolveInput(read, raw));
                else {
                  const wrap = String(resolveInput(read, raw));
                  if (wrap === 'soft' || wrap === 'hard') patch[key] = wrap;
                }
              }
            }
            return patch;
          },
          (patch) => handle.sync(patch as Parameters<TextControlHandle['sync']>[0])
        );
        return Object.freeze({ resetValue });
      },
      imageView(options) {
        claimNativeControl('image-view');
        if (!options || options.src === undefined)
          throw new TypeError('[Authoring] native.imageView requires src');
        if (options.onStatus !== undefined) actions.get(options.onStatus);
        const handle = (facades['image-view'] as ImageViewRuntimeFacade | undefined)?.declare();
        if (!handle) return;
        if (options.onStatus) {
          const onStatus = options.onStatus;
          // ImageViewModuleImpl.off() enforces setup-phase execution; module dispose clears listeners.
          handle.on('loadingStatusChange', (_run, event) => {
            if (alive) observeDelivery(submit(onStatus, event.status));
          });
        }
        addSync(
          (read) => {
            const decorative =
              options.decorative !== undefined && Boolean(resolveInput(read, options.decorative));
            return {
              source: String(resolveInput(read, options.src)),
              a11yMode: decorative ? ('decorative' as const) : ('informative' as const),
              ...(options.alt !== undefined
                ? { alternativeText: String(resolveInput(read, options.alt)) }
                : {}),
              ...(options.fit !== undefined
                ? { fit: resolveInput(read, options.fit) as 'contain' | 'cover' | 'fill' }
                : {}),
            };
          },
          (patch) => handle.sync(patch as Parameters<ImageViewHandle['sync']>[0])
        );
      },
      filePicker(options) {
        claimNativeControl('file-picker');
        if (options?.onSelection !== undefined) actions.get(options.onSelection);
        const reset = make<Handle<'file-reset'>>();
        commands.set(reset, () => undefined);
        return Object.freeze({ reset });
      },
    },
    anatomy: {
      claim(family, config) {
        ensureSetup('anatomy.claim');
        const roles = getAnatomyRoles(family);
        if (!roles)
          throw new TypeError(
            '[Authoring] anatomy.claim requires a family from createAnatomyFamily'
          );
        if (!config || typeof config.role !== 'string' || !Object.hasOwn(roles, config.role))
          throw new TypeError(`[Authoring] unknown anatomy role ${String(config?.role)}`);
        if (claimedRoles.has(family))
          throw new Error(`[Authoring] duplicate anatomy claim for family ${family.debugName}`);
        claimedRoles.set(family, config.role);
        def.anatomy?.claim(family, { role: config.role });
      },
      subscribeParts<R extends PartRoles, K extends keyof R & string>(
        family: AnatomyFamily<R>,
        role: K,
        callback: ((run: ActionContext, parts: OrderedParts<R[K]>) => void) | ActionHandle<[], void>
      ) {
        ensureSetup('anatomy.subscribeParts');
        const roles = getAnatomyRoles(family);
        if (!roles || !Object.hasOwn(roles, role))
          throw new TypeError(`[Authoring] unknown anatomy role ${String(role)}`);
        const isFn = typeof callback === 'function';
        if (!isFn) actions.get(callback);
        const off =
          def.anatomy?.subscribeParts(
            family,
            role,
            (_run, rawParts: readonly AnatomyPartView[]) => {
              if (!alive) return;
              if (isFn) {
                observeDelivery(
                  dispatch(() => {
                    if (!alive) return { status: 'disposed' };
                    const tx = segment();
                    try {
                      callback(
                        tx.run,
                        wrapOrderedParts<R[K]>(rawParts, tx.stagePart, snapshot, tx.check)
                      );
                      return tx.publish();
                    } finally {
                      tx.discard();
                    }
                  })
                );
              } else {
                observeDelivery(submit(callback));
              }
              if (alive && runtime && providers.length > 0) {
                for (const provider of providers) {
                  if (provider.current !== undefined)
                    runtime.context.update(provider.key, wrapProvidedContext(provider.current));
                }
              }
            }
          ) ?? (() => undefined);
        return () => {
          ensureSetup('anatomy.subscribeParts cancel');
          off();
        };
      },
    },
    meta: {
      preference<K extends PreferenceKey>(key: K): PreferenceHandle<K> {
        ensureSetup('meta.preference');
        if (!AUTHORING_PREFERENCE_KEYS.includes(key))
          throw new TypeError(`[Authoring] unsupported preference key: ${String(key)}`);
        const existing = preferences.get(key);
        if (existing) return existing as PreferenceHandle<K>;
        const handle = make<PreferenceHandle<K>>();
        preferences.set(key, handle as PreferenceHandle);
        if (def.meta?.subscribe) {
          disposers.push(
            def.meta.subscribe([key], () => {
              if (!alive || !runtime) return;
              observeDelivery(
                dispatch(() =>
                  publish(new Map([[handle as object, readPreferenceValue(key, runtime)]]), [])
                )
              );
            })
          );
        }
        return handle;
      },
    },
    rule(spec) {
      ensureSetup('rule');
      requireRootLayout('style/material rule');
      if (!spec || typeof spec.when !== 'function')
        throw new TypeError('[Authoring] rule requires a when predicate');
      const hasStyle = 'style' in spec && spec.style !== undefined;
      const hasMaterial = 'material' in spec && spec.material !== undefined;
      if (hasStyle === hasMaterial)
        throw new TypeError('[Authoring] rule requires either style or material');
      const target = 'target' in spec ? ownedDecoration(spec.target) : undefined;
      if (target && !hasStyle) throw new TypeError('[Authoring] only style rules accept targets');
      if (hasStyle) {
        if (isOwnedReadHandle(spec.style)) {
          if (target)
            throw new TypeError('[Authoring] dynamic style rules do not accept decoration targets');
          if (
            !def.state?.bool ||
            !def.rule ||
            !rulePort?.registerExtension ||
            !rulePort.requestStyleReevaluation
          )
            throw new TypeError('[Authoring] dynamic Root style requires the Rule runtime port');
          const style = spec.style as ReadHandle<StyleTokens>;
          const active = def.state.bool(`__authoring_rule_style_${bridgeSeq++}`, false);
          // The stable Rule keeps declaration order and its evaluator-owned gate.
          // Its exported setup intent is empty, so static selector optimization
          // cannot cache or filter a changing style contribution.
          const owner = def.rule({
            when: (w) => w.state(active).eq(true),
            intent: (i) => i.feedback.style.use({ kind: 'tw', tokens: [] }),
          });
          if (dynamicRuleStyles.size === 0)
            rulePort.registerExtension({
              transformRules: (rules) => {
                // Meta invalidation can enter Rule directly. Refresh its read
                // view before capturing a token snapshot, not after projection.
                samplePreferences();
                return rules.map((rule) => {
                  const current = dynamicRuleStyles.get(rule.id);
                  return current
                    ? {
                        ...rule,
                        intent: {
                          kind: 'ops' as const,
                          ops: [{ kind: 'feedback.style.use' as const, handles: [current] }],
                        },
                      }
                    : rule;
                });
              },
            });
          dynamicRuleStyles.set(owner.id, { kind: 'tw', tokens: [] });
          let matched = false;
          addSync(
            (read) => {
              const nextMatched = Boolean(spec.when(read));
              const value = nextMatched ? read.get(style) : { kind: 'tw', tokens: [] };
              if (!value || value.kind !== 'tw' || !Array.isArray(value.tokens))
                throw new TypeError('[Authoring] dynamic Root style requires a tw token value');
              const tokens = [...value.tokens];
              for (const token of tokens) assertTwTokenV0(token, 'dynamic Root style');
              return { matched: nextMatched, style: { kind: 'tw' as const, tokens } };
            },
            (value) => {
              const next = value as { matched: boolean; style: StyleHandle };
              const gateChanged = matched !== next.matched;
              dynamicRuleStyles.set(owner.id, next.style);
              matched = next.matched;
              if (gateChanged) {
                if (typeof statePort?.set === 'function') statePort.set(active, matched);
                else active.set(matched);
              } else if (matched) rulePort.requestStyleReevaluation!();
            }
          );
          return;
        }
        const style = spec.style as StyleHandle;
        const copied: StyleHandle = { kind: style.kind, tokens: [...style.tokens] };
        if (spec.when.length === 0) {
          if (Boolean(spec.when(undefined as never))) {
            def.rule({
              when: (w) => w.t(),
              intent: (i) =>
                target ? i.feedback.style.to(target).use(copied) : i.feedback.style.use(copied),
            });
          }
        } else if (def.state?.bool && def.rule) {
          const active = def.state.bool(`__authoring_rule_style_${bridgeSeq++}`, false);
          const rule: Parameters<typeof def.rule>[0] = {
            when: (w) => w.state(active).eq(true),
            intent: (i) =>
              target ? i.feedback.style.to(target).use(copied) : i.feedback.style.use(copied),
          };
          const coreState = (key: object) => coreFocusStates.get(key) ?? bridgedStates.get(key);
          const positive = hasClosedBooleanReadSyntax(spec.when)
            ? necessaryPositiveReads<object>(
                (get) => spec.when({ get: get as ReadContext['get'] }),
                (key) => {
                  if (!initializers.has(key) && !coreFocusStates.has(key)) return false;
                  const state = coreState(key) as { __stateKind?: string } | undefined;
                  const value = inferDefaultValue(key);
                  return (
                    state?.__stateKind === 'bool' && value.known && typeof value.value === 'boolean'
                  );
                }
              )
            : null;
          if (positive) attachAuthoringRuleProjection(rule, positive.map(coreState));
          def.rule(rule);
          addSync(
            (read) => Boolean(spec.when(read)),
            (matched) => {
              if (typeof statePort?.set === 'function') statePort.set(active, Boolean(matched));
              else active.set(Boolean(matched));
            }
          );
        }
      } else {
        if (!declaredCaps.has('material'))
          throw new Error('[Authoring] material rules require def.view.material()');
        const candidate = snapshotMaterialCandidate(
          (spec as { material: MaterialCandidate }).material
        );
        if (def.state?.bool && def.rule) {
          const active = def.state.bool(`__authoring_rule_material_${bridgeSeq++}`, false);
          def.rule({
            when: (w) => w.state(active).eq(true),
            intent: (i) => i.feedback.material.use(candidate),
          });
          if (materialRuleSyncs.length === 0) {
            addSync(
              (read) => materialRuleSyncs.map((entry) => Boolean(entry.when(read))),
              (matched) => {
                const flags = matched as boolean[];
                const write = (handle: { set(v: boolean): void }, next: boolean) => {
                  if (typeof statePort?.set === 'function') statePort.set(handle, next);
                  else handle.set(next);
                };
                // Withdraw deactivated candidates before submitting newly active ones
                // so intermediate frames never observe overlapping mutually-exclusive rules.
                for (let i = 0; i < materialRuleSyncs.length; i++) {
                  const entry = materialRuleSyncs[i]!;
                  const next = Boolean(flags[i]);
                  if (!next && entry.current !== false) {
                    entry.current = false;
                    write(entry.active, false);
                  }
                }
                for (let i = 0; i < materialRuleSyncs.length; i++) {
                  const entry = materialRuleSyncs[i]!;
                  const next = Boolean(flags[i]);
                  if (next && entry.current !== true) {
                    entry.current = true;
                    write(entry.active, true);
                  }
                }
              }
            );
          }
          materialRuleSyncs.push({ when: spec.when, active });
        }
      }
    },
    props: {
      define<const S extends object & { [F in keyof S]: Field }>(schema: S): Props<S> {
        const fields: Record<string, object> = Object.create(null);
        for (const [name, spec] of Object.entries(schema as Record<string, Field>)) {
          if (inputs.has(name)) throw new TypeError(`[Authoring] duplicate input ${name}`);
          let normalizedSpec: Field = spec;
          if ('constraints' in spec && spec.constraints !== undefined) {
            if (spec.type !== 'number' && spec.type !== 'number-list') {
              throw new TypeError(
                `[Authoring] prop ${name}: constraints are only supported on number and number-list props`
              );
            }
            const isList = spec.type === 'number-list';
            const validated = isList
              ? validateNumberListConstraintsSpec(spec.constraints, `prop ${name}.constraints`)
              : validateNumberConstraintsSpec(spec.constraints, `prop ${name}.constraints`);
            normalizedSpec = { ...spec, constraints: validated } as Field;
            if ('default' in spec && spec.default !== undefined) {
              const err = isList
                ? numberListConstraintViolation(spec.default, validated)
                : numberConstraintViolation(spec.default, validated as NumberConstraints);
              if (err) throw new RangeError(`[Authoring] prop ${name} default: ${err}`);
            }
          } else if (
            spec.type === 'number-list' &&
            'default' in spec &&
            spec.default !== undefined &&
            !isNumberArray(spec.default)
          ) {
            throw new TypeError(`[Authoring] prop ${name} default must be a number list`);
          } else if (
            spec.type === 'string-list' &&
            'default' in spec &&
            spec.default !== undefined &&
            !isStringArray(spec.default)
          ) {
            throw new TypeError(`[Authoring] prop ${name} default must be a string list`);
          }
          if ('empty' in spec && spec.empty !== undefined) {
            const rawSpec = spec as {
              type: string;
              empty?: unknown;
              optional?: unknown;
              controlMode?: unknown;
              default?: unknown;
              options?: readonly string[];
            };
            if (
              typeof rawSpec.empty !== 'string' ||
              !(AUTHORING_PROP_EMPTY_MODES as readonly string[]).includes(rawSpec.empty)
            ) {
              throw new TypeError(
                `[Authoring] prop ${name}.empty must be one of: ${AUTHORING_PROP_EMPTY_MODES.join(', ')}`
              );
            }
            if (rawSpec.controlMode === 'fixed-instance') {
              throw new TypeError(
                `[Authoring] prop ${name}.empty cannot be combined with controlMode: 'fixed-instance'`
              );
            }
            if (!rawSpec.optional && rawSpec.default === undefined) {
              throw new TypeError(
                `[Authoring] prop ${name} with empty: 'fallback' requires a default`
              );
            }
            const d = rawSpec.default;
            if (!rawSpec.optional && !defaultMatchesFieldType(rawSpec.type, d, rawSpec.options)) {
              throw new TypeError(
                `[Authoring] prop ${name} default is invalid for empty: 'fallback'`
              );
            }
          }
          const key = make<object>();
          fields[name] = key;
          inputs.set(name, { spec: normalizedSpec, key });
          const defaults = 'default' in normalizedSpec ? { default: normalizedSpec.default } : {};
          const empty = normalizedSpec.empty === undefined ? {} : { empty: normalizedSpec.empty };
          // A host cannot supply undefined as a value of an optional field: it means omitted.
          // With empty: 'fallback' it is an empty value, which keeps the last accepted one.
          const omission =
            normalizedSpec.optional && normalizedSpec.empty === undefined
              ? { omitUndefined: true }
              : {};
          const type =
            normalizedSpec.type === 'string-list' || normalizedSpec.type === 'number-list'
              ? 'any'
              : normalizedSpec.type;
          const descriptor = {
            type,
            ...(normalizedSpec.type === 'enum' ? { options: normalizedSpec.options } : {}),
            ...defaults,
            ...empty,
            ...omission,
          };
          def.props.define({
            [name]: descriptor,
          } as Parameters<typeof def.props.define>[0]);
        }
        return Object.freeze(fields) as Props<S>;
      },
    },
    state: {
      define<T>(
        name: string,
        options: {
          initialize(read: ReadContext): T;
          constraints?: NumberConstraints | NumberListConstraints;
        }
      ) {
        const key = make<StateHandle<T>>();
        if (!options || typeof options !== 'object' || typeof options.initialize !== 'function') {
          throw new TypeError(`[Authoring] state ${name} requires an initialize function`);
        }
        for (const optKey of Object.keys(options)) {
          if (optKey !== 'initialize' && optKey !== 'constraints') {
            throw new TypeError(`[Authoring] unknown state option ${name}.${optKey}`);
          }
        }
        if (options.constraints !== undefined) {
          const validated = validateNumberListConstraintsSpec(
            options.constraints,
            `state ${name}.constraints`
          );
          stateConstraints.set(key, { name, spec: validated });
        }
        initializers.set(key, options.initialize);
        if (bridged && statePort && typeof def.state?.bool === 'function') {
          const coreState = createCoreState(name, key);
          if (coreState) {
            bridgedStates.set(key, coreState);
            linkBridgedState(key, coreState, true);
          }
        }
        return key;
      },
    },
    derive<T>(_name: string, compute: (read: ReadContext) => T) {
      const key = make<DerivedHandle<T>>();
      derivations.set(key, compute);
      return key;
    },
    context: {
      provide(key, compute) {
        ensureSetup('context.provide');
        assertContextKey(key, 'context.provide');
        def.context.provide(key, { [CONTEXT_ENVELOPE]: 1 });
        providers.push({ key, compute });
      },
      consume<T>(key: ContextKey<T>) {
        return consumeContext(key, false, 'context.consume');
      },
      consumeOptional<T>(key: ContextKey<T>) {
        return consumeContext(key, true, 'context.consumeOptional') as ConsumedContext<Option<T>>;
      },
    },
    action<A extends readonly unknown[], R>(
      _name: string,
      execute: (run: ActionContext, ...args: A) => R
    ) {
      const key = make<ActionHandle<A, R>>();
      actions.set(key, execute);
      return key;
    },
    task(name, options, execute) {
      ensureSetup('tasks');
      const task = createTaskGroup(taskHost(), name, options, execute, options.lifetime);
      groups.set(task.handle, task);
      return task.handle;
    },
    expose: {
      method(name, command) {
        claimExposeName(name);
        const invoke = commands.get(command);
        if (!invoke) throw new TypeError('[Authoring] expected an owned command handle');
        if (exposedCommands.has(command))
          throw new Error('[Authoring] command handle already exposed');
        exposedCommands.add(command);
        def.expose.method(name, (...args: unknown[]) => (alive ? invoke(...args) : undefined));
      },
      action<A extends readonly unknown[], R>(name: string, action: ActionHandle<A, R>) {
        claimExposeName(name);
        actions.get(action);
        def.expose.method(name, (...args: A) => {
          const captured = snapshot(args) as A;
          const result = dispatch(() => runSegment(undefined, action, captured));
          if (result.status !== 'committed') return result;
          if (!alive && typeof result.value === 'boolean') return false;
          return result.value !== undefined ? result.value : result;
        });
      },
      event<T>(name: string) {
        claimExposeName(name);
        const event = make<EventHandle<T>>();
        events.set(event, name);
        def.expose.event(name, { payload: 'json', options: { delivery: 'propagate' } });
        return event;
      },
      state(name, handle) {
        claimExposeName(name);
        if (coreFocusStates.has(handle) && def.expose?.state) {
          def.expose.state(name, coreFocusStates.get(handle) as never);
          return;
        }
        if (bridgedStates.has(handle) && def.expose?.state) {
          def.expose.state(name, bridgedStates.get(handle) as never);
          return;
        }
        if (statePort && typeof def.state?.bool === 'function' && def.expose?.state) {
          const coreState = createCoreState(name, handle);
          if (coreState) {
            def.expose.state(name, coreState as never);
            bridgedStates.set(handle, coreState);
            linkBridgedState(handle, coreState, initializers.has(handle));
            return;
          }
        }
        const projection = createProjection(handle);
        projections.push(projection);
        def.expose.value(name, projection.value);
      },
      controlled(prop, request, local) {
        ensureSetup('expose.controlled');
        const input = Array.from(inputs.values()).find(({ key }) => key === prop);
        if (!events.has(request) || (local && !initializers.has(local)) || !input)
          throw new TypeError('[Authoring] controlled inputs require local declarations');
        if (!local && input.spec.empty !== undefined)
          throw new TypeError(
            '[Authoring] a controlled input without local state is fixed-instance and cannot declare empty'
          );
        controlled.set(prop, { request, local });
      },
    },
    observe(watched, signal) {
      ensureSetup('observe');
      actions.get(signal);
      observers.push({
        keys: Array.isArray(watched) ? [...watched] : [watched as AnyRead],
        signal,
      });
    },
    event: {
      on(type: string, action: ActionHandle<any, any>, response?: InputResponse<any>) {
        ensureSetup('event.on');
        requireRootLayout('root event');
        def.event.on(type as SemanticEventType, listen(type, action, response, owner.sourceName));
      },
      onGlobal(type: string, action: ActionHandle<any, any>, response?: InputResponse<any>) {
        ensureSetup('event.onGlobal');
        def.event.onGlobal(
          type as SemanticEventType,
          listen(type, action, response, owner.sourceName)
        );
      },
    },
    lifecycle: {
      onCreated(action) {
        ensureSetup('lifecycle.onCreated');
        actions.get(action);
        created.push(action);
      },
      onUnmounted(action) {
        ensureSetup('lifecycle.onUnmounted');
        actions.get(action);
        cleanup.push(action);
        def.lifecycle.onUnmounted(() => {
          releaseView();
          if (alive) observeDelivery(submit(action));
        });
      },
    },
  };
  const owner: Installation = {
    def: definition,
    hooks: new Map(),
    active: new Set(),
    traits: new Map(),
    sourceName: ownerName,
    focusable: installFocusable,
    accessible: installAccessible,
    trigger: installTrigger,
    controlLabel: installControlLabel,
    focusScope: installFocusScope,
    focusRoving: installFocusRoving,
  };
  let lifecycleInstalled = false;
  function installLifecycle() {
    if (lifecycleInstalled) return;
    lifecycleInstalled = true;
    def.props.watchRawAll((run, raw) => {
      if (!alive || !inputs.size) return;
      let next: Changes;
      try {
        next = inputChanges(raw, run?.props?.get?.());
      } catch (error) {
        if (!reportInputRejection(error)) throw error;
        return;
      }
      observeDelivery(dispatch(() => publish(next, [])));
    });
    def.lifecycle.onCreated((run) => {
      declaring = false;
      runtime = run;
      const raw = run.props.getRaw();
      const resolved = run.props.get?.();
      let writes: Changes;
      try {
        writes = inputChanges(raw, resolved);
      } catch (error) {
        if (!(error instanceof InputRejection) || !host?.onInputRejection) throw error;
        let fallback: Changes;
        try {
          fallback = initialInputChanges(raw, resolved);
        } catch (fallbackError) {
          if (fallbackError instanceof InputRejection) throw error;
          throw fallbackError;
        }
        // Report mount delegation only once every prop has a spec-valid typed fallback.
        // Callback errors and later onCreated phase errors propagate unchanged.
        reportInputRejection(error);
        writes = fallback;
      }
      for (const [field, entry] of consumed)
        writes.set(
          field,
          entry.optional ? consumeOptionalValue(entry.key, run) : consumeRequired(entry.key, run)
        );
      for (const [key, handle] of preferences) {
        writes.set(handle, readPreferenceValue(key, run));
      }
      for (const fact of focusFacts) writes.set(fact.handle, fact.read());
      let initializing = true;
      const read = readView(writes, () => initializing);
      try {
        for (const [key, initialize] of initializers) {
          const nextValue = snapshot(initialize(read));
          checkConstrainedStateValue(key, nextValue);
          writes.set(key, nextValue);
        }
      } finally {
        initializing = false;
      }
      alive = true;
      try {
        observeDelivery(dispatch(() => publish(writes, [], undefined, true)));
        for (const signal of created) observeDelivery(submit(signal));
      } catch (error) {
        alive = false;
        pendingObservers.length = 0;
        throw error;
      }
    });
    def.lifecycle.onMounted?.((run) => {
      if (consumed.size) syncConsumed(run);
      viewMounted = true;
      if (tasks.size) {
        epoch?.abort();
        epoch = new AbortController();
        for (const task of tasks.values()) task.bindView(epoch.signal);
      }
      if (deferredFocusObservers.length > 0) {
        const signals = deferredFocusObservers.splice(0);
        for (const signal of signals) if (alive) observeDelivery(submit(signal));
      }
    });
    def.lifecycle.onUpdated?.((run) => {
      if (consumed.size) syncConsumed(run);
    });
    def.lifecycle.onUnmounted(() => {
      releaseView();
    });
    if (preferences.size > 0 && typeof rulePort?.registerExtension === 'function') {
      rulePort.registerExtension({ beforePlan: samplePreferences });
    }
    def.lifecycle.onBeforeDispose(() => {
      alive = false;
      viewMounted = false;
      deferredFocusObservers.length = 0;
      const effects: Effect[] = [...disposers];
      disposers.length = 0;
      for (const task of tasks.values()) effects.push(() => task.dispose());
      for (const projection of projections) projection.disconnect(effects);
      observeDelivery(deliver(effects));
    });
  }
  function renderWith(render: ReturnType<Declaration['setup']>) {
    return <P extends PropsBaseType>(renderer: RendererHandle<P>) => {
      let rendering = true;
      const reads = new Set<object>();
      try {
        const result = normalizeChildren(
          render({
            get: readView(undefined, () => rendering && alive, reads).get,
            svg: renderer.svg,
            slot: renderer.slot,
            decoration: (target) => renderer.decoration(ownedDecoration(target)),
            el(tag, options, children) {
              const childInput = (children ?? null) as TemplateChildrenInput;
              if (options === undefined) return renderer.el(tag, childInput);
              if (!options || typeof options !== 'object' || Array.isArray(options)) {
                return renderer.el(tag, options as never, childInput);
              }
              const props: Record<string, unknown> = { ...options };
              if (options.style !== undefined) {
                const style = options.style;
                // Legacy Template owns mutable tokens. Keep the author's read view immutable.
                props.style =
                  style && typeof style === 'object' && Array.isArray(style.tokens)
                    ? { kind: style.kind, tokens: [...style.tokens] }
                    : style;
              }
              return renderer.el(tag, props, childInput);
            },
            child(proto, { key, props }) {
              const child = bind(proto);
              const type = {
                kind: 'prototype' as const,
                name: child.name,
                ref: child,
                invocation: { key, props: snapshot(props) },
              };
              return renderer.el(type);
            },
          })
        );
        if (rootSurface && nativeControlKind) {
          const tag =
            nativeControlKind === 'image-view'
              ? 'img'
              : nativeControlKind === 'text-control' && textControlMultiline
                ? 'textarea'
                : 'input';
          if (rootSurface.resolution.kind !== 'declared' || rootSurface.resolution.tag !== tag)
            throw new TypeError(`[RootSurface] ${nativeControlKind} requires declared(${tag}).`);
          if (result !== null)
            throw new TypeError('[RootSurface] Native controls require null TemplateChildren.');
        }
        return result;
      } finally {
        rendering = false;
        hasRendered = true;
        renderReads = reads;
      }
    };
  }
  return {
    owner,
    setDeclaring(next: boolean) {
      declaring = next;
    },
    installLifecycle,
    renderWith,
  };
}

function installOwner(
  def: DefHandle<PropsBaseType>,
  decl: Declaration,
  bind: Bridge,
  host?: AuthoringHost
) {
  const created = createAuthoringOwner(def, decl.name, bind, host, false, decl.rootSurface);
  const parent = installation;
  installation = created.owner;
  let render: ReturnType<Declaration['setup']>;
  try {
    render = decl.setup(created.owner.def);
  } finally {
    created.setDeclaring(false);
    installation = parent;
  }
  created.installLifecycle();
  return created.renderWith(render);
}
