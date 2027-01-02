import type {
  ContextKey as HostKey,
  JsonObject,
  PropsBaseType,
  SemanticEventType,
} from '@proto.ui/types';
import type { ScrollAxis } from './scroll.ts';
import { markAdapterWindowLeaf } from './adapter-window-leaf.ts';
import type { A11yPartRelationTarget, A11yRelationSpec, AccessibleHandle } from './a11y';
import type { AnatomyPartView } from './anatomy';
import type { AxisInputHandle, AxisInputSample } from './axis-input';
import type { AxisSample } from './authoring-types';
import type { BoundaryHandle } from './boundary';
import type { ControlLabelFacade, ControlLabelAnatomyPair } from './control-label';
import type {
  FocusableHandle,
  FocusEntryHandle,
  FocusRovingHandle,
  FocusScopeHandle,
} from './focus';
import type { DefHandle, RendererHandle, RunHandle } from './handles';
import type { ContextMenuInputHandle } from './context-menu-input';
import {
  declareMotion,
  motionSettled,
  type HitParticipationRuntimeFacade,
  type ImageViewRuntimeFacade,
  type TextControlRuntimeFacade,
} from './authoring-motion.ts';
import {
  createAuthoringAlignment,
  type AuthoringLayer,
  type AuthoringLayerHost,
} from './authoring-layer.ts';
import type { ImageViewHandle } from './image-view';
import {
  declareModule,
  moduleDeclaration,
  type Prototype,
  type PrototypeModuleDeclaration,
} from './prototype.ts';
import type { ObservedStateHandle, OwnedStateHandle } from './state';
import {
  CONTEXT_ENVELOPE,
  CONTEXT_MISSING,
  createContextSubscriptionTracker,
  providedContextValue,
  wrapProvidedContext,
} from './authoring-context-runtime.ts';
import { createHitParticipationInstaller } from './authoring-hit-participation.ts';
import { createPresenceViewHandle } from './authoring-presence-view.ts';
import { createRegisteredCorePresenceLayer } from './authoring-presence-registry.ts';
import {
  createAccessibleId,
  createFocusRoving,
  createScrollViewHandle,
  createViewGeometryInstaller,
  type GeometryRuntimeFacade,
} from './authoring-view-handles.ts';
import type { OwnedDecorationTarget, StyleHandle } from './spec/feedback/style';
import type { TemplateChildrenInput } from './spec/template';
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
  AUTHORING_DATE_OPTIONS,
  AUTHORING_PREFERENCE_KEYS,
  AUTHORING_PROP_EMPTY_MODES,
  type AuthoringAccessibleRoleValue,
  type AuthoringAccessibleStateKey,
  type AuthoringPreferenceKey,
} from './authoring-contract.ts';
import {
  createAnatomyOrder,
  type AlignmentParts,
  createAnatomyFamily,
  getAnatomyRoles,
  getAnatomyScrollbars,
  labelOptions,
  validateLabelPair,
  normalizeKeyFacts,
  normalizePointerFacts,
  normalizePreferenceValue,
  normalizePressCommitFacts,
  normalizeTextEditFacts,
  captureAlignment,
  type BindReply,
  type Reply,
} from './authoring-capabilities.ts';
import type {
  Accessible,
  AccessibleRole,
  AccessibleRoleValue,
  AccessibleStateKey,
  ActionContext,
  ActionHandle,
  AnatomyFamily,
  AsHook,
  AuthoringScroll,
  AuthoringTemplateNode,
  ConsumedContext,
  ContextKey,
  ControlLabel,
  Definition,
  DerivedHandle,
  DismissReason,
  EventHandle,
  Field,
  Focusable,
  FocusRequestOptions,
  FocusRoving,
  FocusRovingOptions,
  FocusScopeActivationOptions,
  FocusScopeOptions,
  FocusScopeViewHandle,
  OverlayViewHandle,
  ContextMenuInputIntent,
  ContextMenuInputOptions,
  Handle,
  InputReadContext,
  InputResponse,
  MaterialCandidate,
  NumberConstraints,
  NumberListConstraints,
  Option,
  OrderedParts,
  PartRoles,
  TargetAlignmentStatus,
  PreferenceHandle,
  PreferenceKey,
  PreferenceValues,
  Presence,
  PresenceSample,
  Props,
  TypedHandle,
  ReadContext,
  ReadHandle,
  Renderer,
  ScrollSurfaceFacts,
  DualAxisScrollOptions,
  StateHandle,
  DataOperations,
  DateOperations,
  DateFormatOptions,
  NumberFormatOptions,
  NumberOperations,
  PlainRecord,
  PlainValue,
  CallbackList,
  TextOperations,
  ListOperations,
  ViewDefinition,
  WatchedHandle,
  WindowSample,
} from './authoring-types.ts';
import { registerAuthoringPrototype } from './internal/authoring-host.ts';
import { bindings } from './authoring-bindings.ts';
import { createHandle, isCoreHandle } from './handle.ts';
import { inputValue, InputRejection } from './authoring-input.ts';
import {
  createTaskGroup,
  scheduleTaskDelay,
  type TaskGroup,
  type TaskHost,
} from './authoring-task.ts';
import {
  createProjection,
  createQueue,
  deliver,
  observeDelivery,
  throwLegacyDeliveryError,
  unchanged,
  type Changes,
  type Effect,
  type Outcome,
} from './authoring-publication.ts';
import { tryGetActiveAsHookContext } from './internal/authoring-hook-context.ts';
import {
  defaultMatchesFieldType,
  isNumberArray,
  isStringArray,
  snapshot,
} from './authoring-values.ts';
import { snapshotMaterialCandidate, snapshotMaterialSlot } from './material.ts';

export { equals } from './authoring-values.ts';
export { createAnatomyFamily };
export type {
  PartRequestResult,
  PartState,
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
  ActionContextContext,
  ActionHandle,
  AvailableLayoutOptions,
  PresenceConfigurePatch,
  PresenceInterrupt,
  PresenceOwnerHandle,
  PresencePath,
  PresencePathEnd,
  PresenceViewHandle,
  ScrollViewHandle,
  FollowingScrollViewHandle,
  AnatomyDefinition,
  AnatomyCardinality,
  AnatomyFamilySpec,
  AnatomyScrollbars,
  AnatomyRelation,
  AnatomyFamily,
  AnatomyOrder,
  AsHook,
  AuthoringTemplateNode as TemplateNode,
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
  FocusScopeActivationOptions,
  FocusScopeOptions,
  FocusScopeViewHandle,
  OverlayViewHandle,
  ContextMenuInputIntent,
  ContextMenuInputOptions,
  GeometrySample,
  HitParticipationMode,
  HitParticipationViewHandle,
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
  TargetAlignmentConstraints,
  TargetAlignmentStatus,
  TargetAlignmentRequest,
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
  ScrollAxisFacts,
  ScrollSurfaceFacts,
  DualAxisScrollOptions,
  StateDefinition,
  StateHandle,
  StyleTokens,
  TableCoordinates,
  TextEditFacts,
  DataShape,
  DataOperations,
  DateOperations,
  DateFormatOptions,
  NumberFormatOptions,
  NumberOperations,
  PlainRecord,
  PlainValue,
  CallbackList,
  TextOperations,
  ListOperations,
  TextSelectionFacts,
  TypedHandle,
  ViewDefinition,
  ViewStamp,
  WindowSample,
} from './authoring-types.ts';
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
import { admitData, isEmptyPlain, plainTextLength } from './data-admission.ts';
import { listAncestors, listChildren, listPreorder } from './list-hierarchy.ts';
import { canFormatNumber, formatNumber, parseNumber } from './number-format.ts';
import { listAt, listSum, listWith, listWithoutAt } from './list-position.ts';
export { InputRejection } from './authoring-input.ts';
export { tw } from './spec/feedback/style.ts';
export type { SvgFactories, SvgTemplateNode as SvgNode } from './spec/template';
export type { OwnedDecorationTarget } from './spec/feedback/style';
export type { Prototype } from './prototype';

export const data: DataOperations = /* @__PURE__ */ Object.freeze({
  admit: admitData,
  of: (value: PlainValue) => value,
  isEmpty: isEmptyPlain,
  textLength: plainTextLength,
});
export const date: DateOperations = /* @__PURE__ */ Object.freeze({
  format(civilDate: string, locale: string, options: DateFormatOptions) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(civilDate)) return '';
    const instant = new Date(`${civilDate}T00:00:00.000Z`);
    if (Number.isNaN(instant.getTime()) || !instant.toISOString().startsWith(civilDate)) return '';
    const fields = { ...options };
    for (const key of Object.keys(fields)) {
      if (!Object.hasOwn(AUTHORING_DATE_OPTIONS, key))
        throw new TypeError(`[Authoring] unknown date option ${key}`);
      const name = key as keyof DateFormatOptions;
      const choices: readonly string[] = AUTHORING_DATE_OPTIONS[name];
      if (!choices.includes(fields[name]!))
        throw new TypeError(`[Authoring] invalid date option ${key}`);
    }
    const format = (language: string) =>
      new Intl.DateTimeFormat(language, { ...fields, timeZone: 'UTC' }).format(instant);
    try {
      return format(locale);
    } catch {
      return format('en-US');
    }
  },
});

export const number: NumberOperations = /* @__PURE__ */ Object.freeze({
  format: formatNumber,
  parse: parseNumber,
  canFormat: canFormatNumber,
});

export const text: TextOperations = /* @__PURE__ */ Object.freeze({
  utf16Length: (value: string) => value.length,
  sliceUtf16: (value: string, start: number, end: number) =>
    value.slice(start, end).replace(/[\uD800-\uDFFF]/gu, '\uFFFD'),
  trim: (value: string) => value.trim(),
  keep: (value: string, characters: string) =>
    Array.from(value)
      .filter((character) => characters.includes(character))
      .join(''),
  lowercase: (value: string) => value.toLowerCase(),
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
  copy: (values: readonly any[]) => [...values],
  contains: (values: readonly string[], item: string) => values.includes(item),
  unique: (values: readonly string[]) => [...new Set(values)],
  without: (values: readonly string[], item: string) => values.filter((value) => value !== item),
  append: (values: readonly any[], item: any) => [...values, item],
  take: (values: readonly any[], count: number) =>
    Number.isNaN(count) || count <= 0 ? [] : values.slice(0, Math.trunc(count)),
  length: (values: readonly string[] | readonly number[]) => values.length,
  concat: (left: readonly any[], right: readonly any[]) => [...left, ...right],
  retain: (values: readonly string[], allowed: readonly string[]) => {
    const keep = new Set(allowed);
    return values.filter((value) => keep.has(value));
  },
  withoutAll: (values: readonly string[], blocked: readonly string[]) => {
    const drop = new Set(blocked);
    return values.filter((value) => !drop.has(value));
  },
  join: (values: readonly string[], separator: string) => values.join(separator),
  indexOf: (values: readonly string[], item: string) => values.indexOf(item),
  at: listAt as ListOperations['at'],
  with: listWith as ListOperations['with'],
  withoutAt: listWithoutAt as ListOperations['withoutAt'],
  sum: listSum,
  children: listChildren,
  ancestors: listAncestors,
  preorder: listPreorder,
});

const COMPUTING = /* @__PURE__ */ Symbol();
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
interface HookCapture {
  methods: Record<string, unknown>;
  stateHandles: Record<string, unknown>;
  children: Map<string, unknown>;
}

interface Installation {
  def: Definition;
  capture?: HookCapture;
  setPropDefaults?(defaults: Record<string, string | number | boolean>): void;
  hooks: Map<object, unknown>;
  active: Set<object>;
  traits: {
    focusable?: Focusable;
    accessible?: Accessible;
    trigger?: boolean;
    controlLabel?: ControlLabel;
  };
  sourceName: string;
  focusable(): Focusable;
  accessible(): Accessible;
  trigger(): void;
  controlLabel(): ControlLabel;
  focusScope(options: FocusScopeOptions): FocusScopeViewHandle;
  focusRoving(options?: FocusRovingOptions): FocusRoving;
}
let installation: Installation | undefined;
const bridgedOwners = new WeakMap<
  object,
  {
    owner: Installation;
    setDeclaring(next: boolean): void;
    installLifecycle(): void;
    renderWith: ReturnType<typeof createAuthoringOwner>['renderWith'];
    lifecycleInstalled: boolean;
  }
>();

function requireSetup(name: string): Installation {
  if (!installation) throw new Error(`[Authoring] ${name} requires setup`);
  return installation;
}
export function asFocusable(): Focusable {
  const owner = requireSetup('asFocusable');
  return (owner.traits.focusable ??= owner.focusable());
}

export function asAccessible(): Accessible {
  const owner = requireSetup('asAccessible');
  return (owner.traits.accessible ??= owner.accessible());
}

export function asTrigger(): void {
  const owner = requireSetup('asTrigger');
  if (owner.traits.trigger) return;
  owner.trigger();
  owner.traits.trigger = true;
}

export function asControlLabel(): ControlLabel {
  const owner = requireSetup('asControlLabel');
  return (owner.traits.controlLabel ??= owner.controlLabel());
}

export function asFocusScope(options: FocusScopeOptions): FocusScopeViewHandle {
  return requireSetup('asFocusScope').focusScope(options);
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

const NATIVE_LINK_MODULE_DECLARATION = declareModule(
  moduleDeclaration('@proto.ui/native-link/declaration'),
  { navigation: 'native' as const }
);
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
          if (nativeProp === 'link')
            return () => {
              probingModules?.add(NATIVE_LINK_MODULE_DECLARATION);
              return probeStub;
            };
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
    traits: {},
    sourceName: '<module-probe>',
    focusable: () => probeStub as unknown as Focusable,
    accessible: () => probeStub as unknown as Accessible,
    trigger: () => undefined,
    controlLabel: () => probeStub as unknown as ControlLabel,
    focusScope: () => probeStub as unknown as FocusScopeViewHandle,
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
  /** 包装层沿用 owner 的渲染依赖跟踪，保持原有捕获句柄。 */
  render?(renderer: Renderer, setupResult: T): AuthoringTemplateNode | null;
  projectHandle?(
    captured: any,
    setupResult: T,
    setPropDefaults: (defaults: Record<string, string | number | boolean>) => void
  ): T;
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
      const parent = owner.capture;
      if (owner.active.has(install))
        throw new Error(`[Authoring] recursive hook ${declaration.name}`);
      ctx?.rt?.register?.(declaration.name, { privileged: false, mode: 'once' });
      if (owner.hooks.has(install)) {
        const cached = owner.hooks.get(install) as T;
        parent?.children.set(declaration.name, cached);
        return cached;
      }
      owner.active.add(install);
      const prevSource = owner.sourceName;
      owner.sourceName = declaration.name;
      // 子 hook 单独捕获。父级只能通过子句柄访问它的声明。
      const frame: HookCapture = {
        methods: Object.create(null),
        stateHandles: Object.create(null),
        children: new Map(),
      };
      owner.capture = frame;
      try {
        const result = declaration.setup(owner.def);
        owner.capture = undefined;
        let handle = result;
        if (declaration.projectHandle) {
          const methods = Object.freeze(frame.methods);
          const stateHandles = Object.freeze(frame.stateHandles);
          const captured = {
            methods,
            stateHandles,
            getMethod: (name: string) => methods[name],
            getState: (name: string) => stateHandles[name],
            getAsHookHandle: (name: string) => frame.children.get(name),
          };
          const projected = declaration.projectHandle(captured, result, (defaults) =>
            owner.setPropDefaults?.(defaults)
          );
          handle =
            projected && typeof projected === 'object'
              ? Object.assign(Object.create(null), captured, result, projected)
              : projected;
        }
        owner.hooks.set(install, handle);
        parent?.children.set(declaration.name, handle);
        return handle;
      } finally {
        owner.capture = parent;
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
        renderWith: created.renderWith,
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
      const projected = declaration.projectHandle?.(captured, hookResult, (defaults) =>
        ctx.def.props.setDefaults(defaults)
      );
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
      const render = declaration.render;
      if (render) {
        const renderWithOwner = bridge.renderWith((r) => render(r, hookResult));
        Object.assign(merged as object, { render: renderWithOwner });
      }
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

export interface AuthoringHost {
  target: TaskHost['target'];
  bind?: TaskHost['bind'];
  onInputRejection?(reason: InputRejection): void;
  onTaskError?(error: unknown): void;
}
interface Declaration {
  name: string;
  setup(def: Definition): (renderer: Renderer) => AuthoringTemplateNode | null;
}
type Bridge = (spec: Prototype) => Prototype;
export { bindAuthoring } from './internal/authoring-host.ts';

export function definePrototype(decl: Declaration): Prototype {
  if (!decl.name.trim() || typeof decl.setup !== 'function')
    throw new TypeError('[Authoring] expected a named prototype with setup');
  const discoveredModules = discoverAuthoringModules(decl.setup);
  const proto: Prototype = {
    name: decl.name,
    ...(discoveredModules.length > 0 ? { modules: discoveredModules } : {}),
    setup: (def) => installOwner(def, decl, (child) => child),
  };
  registerAuthoringPrototype(proto, (def, bind, host) => installOwner(def, decl, bind, host));
  return proto;
}

type AnyRead = WatchedHandle | ReadHandle<unknown>;
type TaskLifetime = Pick<TaskGroup<[], void>, 'bindView' | 'dispose'>;
type Signal = ActionHandle<[], void>;
type Projection = ReturnType<typeof createProjection>;
type Provider = {
  key: HostKey;
  compute: (read: ReadContext) => unknown;
  projection?: unknown;
  current?: unknown;
};
type ReactiveSync = {
  compute: (read: ReadContext) => unknown;
  apply: (value: unknown) => void;
  current?: unknown;
  interrupted?: boolean;
  /** Applying it can release the view as part of this very publication, as presence does. */
  movesView?: boolean;
  /** A public state. Whoever this publication calls may read it. */
  isState?: boolean;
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
type AxisMode = 'horizontal' | 'vertical' | 'both';
type AxisRuntimeFacade = { declare<P extends PropsBaseType = PropsBaseType>(): AxisInputHandle<P> };

type RuleMetaRuntimeFacade = { get(key: string): unknown };

function resolveInput<T>(read: ReadContext, input: T | ReadHandle<T>): T {
  return isCoreHandle(input) ? (read.get(input as ReadHandle<T>) as T) : (input as T);
}

function createAuthoringOwner(
  def: DefHandle<PropsBaseType>,
  ownerName: string,
  bind: Bridge,
  host?: AuthoringHost,
  bridged = false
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
    | { registerExtension?(ext: { beforePlan?: (ctx: unknown) => unknown }): void }
    | undefined;
  const inputs = new Map<object, { name: string; spec: Field }>();
  const inputNames = new Set<string>();
  const cells: Changes = new Map();
  const initializers = new Map<object, (read: ReadContext) => unknown>();
  const stateConstraints = new Map<object, { name: string; spec: NumberListConstraints }>();
  const derivations = new Map<object, (read: ReadContext) => unknown>();
  const actions = bindings('action', new WeakMap<Handle<'action'>, object>());
  const events = new Map<object, string>();
  const legacyEvents = new WeakSet<object>();
  const projections: Projection[] = [];
  const providers: Provider[] = [];
  const syncs: ReactiveSync[] = [];
  const materialRuleSyncs: {
    when: (read: ReadContext) => boolean;
    active: { set(v: boolean): void };
    current?: boolean;
  }[] = [];
  const consumed = new Map<object, { key: HostKey; optional: boolean }>();
  const controlled = new Map<object, { request: object; local?: object }>();
  const observers: { keys: readonly AnyRead[]; signal: Signal; last?: readonly unknown[] }[] = [];
  const created: ActionHandle<any, any>[] = [];
  const mounted: Signal[] = [];
  const updated: Signal[] = [];
  const cleanup = new Set<object>();
  const tasks = new Map<Handle<'task'>, TaskLifetime>();
  const groups = bindings('task', tasks);
  const exposedNames = new Set<string>();
  const commands = new Map<object, (...args: unknown[]) => unknown>();
  const exposedCommands = new Set<object>();
  const preferences = new Map<AuthoringPreferenceKey, PreferenceHandle>();
  const coreFocusStates = new Set<object>();
  const bridgedStates = new Map<object, unknown>();
  const styleConditions = new Set<object>();
  /** Reads each fact again when setup ends, since a later configuration changes it in silence. */
  const facts: (() => void)[] = [];
  let installedFocusable: FocusableHandle<PropsBaseType> | undefined;
  let focusDisabled = false;
  const claimedRoles = new Map<object, string>();
  let requestNames: Set<string> | undefined;
  const declaredCaps = new Set<string>();
  const declaredAccessibleStates = new Set<AuthoringAccessibleStateKey>();
  const groupRelations = new Set<string>();
  const declaredRelations = new Set<string>();
  let declaredAccessibleRole = false;
  let declaredAccessibleTree = false;
  let declaredControlLabel = false;
  const disposers: Effect[] = [];
  const contextTracker = createContextSubscriptionTracker();
  let nativeControlKind: 'text-control' | 'image-view' | 'file-picker' | undefined;
  let textControlMultiline = false;
  let nativeControlHosted = false;
  let adapterWindow: Parameters<Definition['view']['window']>[0] | undefined;
  let adapterWindowAxis: ScrollAxis | undefined;
  let bridgeSeq = 0;
  const pendingObservers: Signal[] = [];
  let methodObservers: Signal[] | undefined;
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
  // 同步方法独占本轮队列。嵌套方法和受控输入确认只交付自己的观察者，
  // 不能提前执行外层尚未完成事件交付的观察者。
  function runSynchronous(next: () => Outcome): Outcome {
    const outer = methodObservers;
    const observers: Signal[] = [];
    const generation = viewGeneration;
    methodObservers = observers;
    try {
      const result = next();
      if (result.status === 'disposed') return result;
      // The change stands even when someone outside fails on it, and so do its own reactions.
      const errors = result.status === 'effect-failed' ? [...result.errors] : [];
      for (const signal of observers) {
        if (!alive || generation !== viewGeneration) break;
        try {
          observeDelivery(runSegment<[], void>(undefined, signal, []));
        } catch (error) {
          if (!errors.length) throw error;
          errors.push(error);
        }
      }
      return result.status === 'effect-failed' ? { ...result, errors } : result;
    } finally {
      methodObservers = outer;
    }
  }
  /** A preference changes outside any callback, and what follows it can show or hide the view. */
  function fromHost(work: () => void) {
    if (invokeInCallbackScope && !isActive()) invokeInCallbackScope(work);
    else work();
  }
  function dispatch(next: () => Outcome) {
    if (bridged && isActive() && !methodObservers) return next();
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
  function defaultInput(target: object): unknown {
    const spec = inputs.get(target)?.spec;
    if (spec) {
      if (spec.optional) return { kind: 'omitted' };
      if (spec.default !== undefined) return spec.default;
      if (spec.type === 'boolean') return false;
      if (spec.type === 'string') return '';
      if (spec.type === 'number') return 0;
      if (spec.type === 'number-list') return [];
      if (spec.type === 'enum') return spec.options[0] ?? '';
    }
    for (const pref of preferences.values()) if (pref === target) return 'unknown';
    if (consumed.get(target)?.optional) return OPTION_NONE;
    throw new Error('unresolved');
  }
  function createCoreState(name: string, handle: object): { set(v: never): void } | null {
    if (typeof def.state?.bool !== 'function') return null;
    const spec = inputs.get(handle)?.spec;
    if (spec) {
      if (spec.optional || spec.type === 'string-list') return null;
      if (spec.type === 'enum') {
        const options = [...spec.options];
        return typeof def.state.enum === 'function'
          ? def.state.enum(name, spec.default ?? options[0] ?? '', { options })
          : null;
      }
      if (spec.type === 'number-list')
        return typeof def.state.numberList === 'function'
          ? def.state.numberList(name, [...(spec.default ?? [])])
          : null;
    }
    // Project initial values with the same shared reads and cycle detection as runtime views.
    let inferred: unknown;
    try {
      const read = readView(undefined, () => declaring, { inferDefaults: true });
      inferred = read.get(handle as ReadHandle<unknown>);
    } catch {
      // A required Context, for example, is only available after setup.
    }
    const constraint = stateConstraints.get(handle)?.spec;
    if (constraint && hasNumberListOnlyConstraints(constraint)) {
      const initial = Array.isArray(inferred) && inferred.every(Number.isFinite) ? inferred : [];
      return typeof def.state.numberList === 'function'
        ? def.state.numberList(name, initial)
        : null;
    }
    // A sample cannot establish the finite, zero-normalizing 0.3 number.list
    // domain. Keep ordinary array values on the readonly projection path.
    if (Array.isArray(inferred)) return null;
    if (constraint) {
      const { min, max } = constraint;
      const initial = typeof inferred === 'number' ? inferred : (min ?? 0);
      if (
        typeof min === 'number' &&
        typeof max === 'number' &&
        typeof def.state.numberRange === 'function'
      )
        return def.state.numberRange(name, initial, { min, max });
      inferred = initial;
    }
    if (inferred === undefined) return def.state.bool(name, false);
    if (typeof inferred === 'boolean') return def.state.bool(name, inferred);
    if (typeof inferred === 'string' && typeof def.state.string === 'function')
      return def.state.string(name, inferred);
    if (typeof inferred === 'number' && typeof def.state.numberDiscrete === 'function')
      return def.state.numberDiscrete(name, inferred);
    return null;
  }
  let runtime: RunHandle<PropsBaseType>;
  let alive = false;
  let epoch: AbortController | undefined;
  let viewPhase: 'detached' | 'mounting' | 'mounted' = 'detached';
  let viewGeneration = 0;
  let localPressActions: Set<object> | undefined;
  const deferredFocusObservers: Signal[] = [];
  function releaseView() {
    if (viewPhase !== 'detached') viewGeneration++;
    alignment?.withdraw();
    viewPhase = 'detached';
    deferredFocusObservers.length = 0;
    epoch?.abort();
    epoch = undefined;
  }
  let declaring = true;
  /** What runs after the action that runs now, while its view is there. */
  let acting: ((effect: Effect) => void) | undefined;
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
  function registerMethod<A extends readonly unknown[]>(name: string, fn: (...args: A) => unknown) {
    def.expose.method(name, fn);
    if (owner.capture) owner.capture.methods[name] = fn;
  }
  function captureState(name: string, state: unknown) {
    if (owner.capture && !name.startsWith('__authoring_'))
      owner.capture.stateHandles[name] = activeContext
        ? activeContext.rt.projectState(state)
        : state;
  }
  function claimSingletonCap(kind: string): void {
    ensureSetup(`view.${kind}`);
    if (declaredCaps.has(kind)) throw new Error(`[Authoring] duplicate capability: ${kind}`);
    declaredCaps.add(kind);
  }
  function claimNativeControl(kind: 'text-control' | 'image-view' | 'file-picker'): void {
    ensureSetup(`native.${kind}`);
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
      (next) => setCoreState(coreState, next),
      false,
      true
    );
  }
  function checkConstrainedStateValue(state: object, value: unknown): void {
    if (styleConditions.has(state) && typeof value !== 'boolean')
      throw new TypeError('[Authoring] style rule state must be boolean');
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
  function addSync(
    compute: (read: ReadContext) => unknown,
    apply: (value: unknown) => void,
    movesView = false,
    isState = false
  ): void {
    syncs.push({ compute, apply, movesView, isState });
  }
  function isOwnedReadHandle(value: unknown): value is ReadHandle<unknown> {
    if (typeof value !== 'object' || value === null) return false;
    if (initializers.has(value) || derivations.has(value) || consumed.has(value)) return true;
    if (inputs.has(value)) return true;
    for (const pref of preferences.values()) if (pref === value) return true;
    return cells.has(value);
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
  // A read view owns its derived values. Publication invalidates all views
  // still open on this owner, including any suspended action.
  let readRevision = 0;
  function readView(
    writes?: Changes,
    valid: () => boolean = () => alive,
    { track, inferDefaults }: { track?: Set<object>; inferDefaults?: boolean } = {}
  ): ReadContext {
    let revision = readRevision;
    let derived: Map<object, unknown> | undefined;
    const get = (key: object, reads?: Set<object>): unknown => {
      if (!valid()) throw new Error('[Authoring] expired read context');
      if (writes?.has(key)) {
        if (reads) reads.add(key);
        return writes.get(key);
      }
      if (cells.has(key)) {
        if (reads) reads.add(key);
        return cells.get(key);
      }
      const compute = derivations.get(key) ?? (inferDefaults && initializers.get(key));
      if (!compute && inferDefaults) return defaultInput(key);
      if (!compute) throw new TypeError('[Authoring] foreign or uninitialized handle');
      if (revision !== readRevision) {
        revision = readRevision;
        derived = undefined;
      }
      const values = (derived ??= new Map());
      if (values.has(key)) {
        const value = values.get(key);
        if (value === COMPUTING) throw new Error('[Authoring] cyclic read');
        return value;
      }
      values.set(key, COMPUTING);
      try {
        const result = compute(view);
        const value = inferDefaults ? snapshot(result) : result;
        values.set(key, value);
        return value;
      } catch (error) {
        values.delete(key);
        throw error;
      }
    };
    const read = (reads?: Set<object>): ReadContext => ({
      get: ((key: object) => get(key, reads)) as ReadContext['get'],
    });
    const view = read(track);
    // Action reads outside a derivation do not contribute to its cached value.
    return writes && track ? read() : view;
  }
  function runSegment<A extends readonly unknown[], R>(
    shouldEmit: (() => boolean) | undefined,
    action: ActionHandle<A, R>,
    args: A,
    generation = viewGeneration,
    legacyRequest = false,
    isLifecycleCleanup = cleanup.has(action)
  ): Outcome {
    if (!alive || generation !== viewGeneration) return { status: 'disposed' };
    const tx = segment();
    const outer = acting;
    acting = tx.stagePart;
    if (isLifecycleCleanup) lifecycleCleanupDepth++;
    try {
      const result = actions.get(action)(tx.run, ...args);
      return alive ? tx.publish(result, shouldEmit, legacyRequest) : { status: 'disposed' };
    } finally {
      acting = outer;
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
    shouldEmit?: () => boolean,
    contextWrites?: Map<HostKey, unknown>
  ): Outcome {
    if (!alive) return { status: 'disposed' };
    let changed = initial || Boolean(contextWrites?.size);
    let inputChanged = false;
    let needsRender = !hasRendered && !bridged;
    for (const [key, next] of writes) {
      if (unchanged(cells.get(key), next)) continue;
      changed = true;
      if (inputs.has(key)) inputChanged = true;
      if (renderReads.has(key)) needsRender = true;
    }
    const effectItems = effects.map((effect) => () => {
      if (alive && (!shouldEmit || shouldEmit())) effect();
    });
    if (!changed) return deliver(effectItems, value);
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
    readRevision++;
    for (const [index, observer] of observers.entries()) {
      const next = watched[index]!;
      if (!initial && !unchanged(observer.last, next)) {
        // A focus fact can be fulfilled before the authored view has mounted. The
        // exposed fact updates at once, while authored reactions wait for the
        // mount so a pre-mount observation cannot leak across an unmount/remount.
        const focusObservation =
          viewPhase !== 'mounted' &&
          observer.keys.some((key) => coreFocusStates.has(key as object));
        if (focusObservation) {
          if (!deferredFocusObservers.includes(observer.signal))
            deferredFocusObservers.push(observer.signal);
        } else if (methodObservers) {
          methodObservers.push(observer.signal);
        } else if (inputChanged) {
          reserve(() => runSegment<[], void>(undefined, observer.signal, []));
        } else {
          pendingObservers.push(observer.signal);
        }
      }
      observer.last = next;
    }
    const notifications: Effect[] = [];
    let generation = viewGeneration;
    // An earlier notification may dispose this instance; its modules then take no more writes.
    const notifyModules = (effect: Effect) =>
      notifications.push(() => {
        if (alive) effect();
      });
    const publishStates = () => {
      for (const [index, projection] of projections.entries())
        projection.publish(projected[index], initial, notifications);
    };
    const applySync = (index: number) => {
      const entry = syncs[index]!;
      const next = synced[index];
      if (initial || !unchanged(entry.current, next)) {
        entry.current = next;
        notifyModules(() => {
          if (!unchanged(entry.current, next)) return;
          // A view that came back meanwhile has read its interrupted entries already.
          if (generation !== viewGeneration && viewPhase !== 'mounted') {
            // 保留已计算的基线，避免卸载清理写入内部状态时重放旧视图的通知。
            entry.interrupted = true;
            return;
          }
          entry.interrupted = false;
          entry.apply(next);
          // The instance lives on without that view, and its public states stay true.
          if (entry.movesView) generation = viewGeneration;
        });
      }
    };
    // Whoever an effect calls reads what this part says now. A 0.3 subscriber of the Context may
    // act at once, and its events must not overtake those of this change.
    if (bridged) {
      publishStates();
      for (const index of syncs.keys()) if (syncs[index]!.isState) applySync(index);
      notifications.push(...effectItems);
    }
    for (const [index, provider] of providers.entries()) {
      // An explicit replacement lasts until the reactive projection itself changes.
      const projection = provided[index];
      const changedProjection = !unchanged(provider.projection, projection);
      if (!changedProjection && !contextWrites?.has(provider.key)) continue;
      provider.projection = projection;
      const next = changedProjection ? projection : contextWrites!.get(provider.key);
      // A descendant may have replaced the host value since our last publication.
      provider.current = next;
      notifyModules(() => {
        if (!unchanged(provider.current, next)) return;
        runtime.context.update(provider.key, wrapProvidedContext(next));
      });
    }
    if (!bridged) publishStates();
    for (const index of syncs.keys()) if (!bridged || !syncs[index]!.isState) applySync(index);
    if (!initial) geometry.schedule(needsRender, runtime, notifyModules);
    if (!bridged) notifications.push(...effectItems);
    return deliver(notifications, value);
  }

  function segment() {
    const local = providers.length
      ? {
          owns: (key: HostKey) => providers.some((provider) => provider.key === key),
          writes: new Map<HostKey, unknown>(),
        }
      : undefined;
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
    // One union covers the whole action, including the dependencies of
    // children served from cache. No per-derivation transitive copies.
    const dependencies = derivations.size ? new Set<object>() : undefined;
    const read = readView(writes, () => open && alive, { track: dependencies });
    // 部件命令与同步方法的通知绑定发起视图。普通 action 的事件属于实例。
    const generation = viewGeneration;
    const isCurrentView = () => alive && generation === viewGeneration;
    const stagePart = (effect: Effect) =>
      stage(() => {
        if (isCurrentView()) effect();
      });
    const bindReply: BindReply = (handle) => {
      const callback = handle as ActionHandle<[Reply], void>;
      actions.get(callback);
      return (result) => {
        if (!isCurrentView()) return;
        observeDelivery(
          dispatch(() =>
            isCurrentView()
              ? runSegment<[typeof result], void>(undefined, callback, [
                  snapshot(result) as typeof result,
                ])
              : { status: 'disposed' }
          )
        );
      };
    };
    const refs: AlignmentParts | undefined = alignment
      ? { family: overlayFamily!, parts: new WeakMap() }
      : undefined;
    const anatomyOrder = createAnatomyOrder({
      structure: (activeContext?.ports as Record<string, unknown> | undefined)
        ?.anatomy as Parameters<typeof createAnatomyOrder>[0]['structure'],
      refs,
      bindReply,
      getAnatomy: () => runtime?.anatomy,
      isCleanup: () => lifecycleCleanupDepth > 0,
      claimedRoles,
      stage: stagePart,
      snapshot,
      check,
    });
    const run: ActionContext = {
      captureViewOperation() {
        check();
        const operation = runtime.lifecycle.captureViewOperation();
        return createHandle({
          isCurrent: () => isCurrentView() && operation?.isCurrent() === true,
        });
      },
      get: read.get,
      isCurrentView: () => open && isCurrentView(),
      now() {
        check();
        return performance.now();
      },
      anatomy: Object.freeze({ order: anatomyOrder }),
      context: contextTracker.actionContext(() => runtime.context as never, check, local),
      targetAlignment(request) {
        check();
        if (!refs) throw new TypeError('[Authoring] positioning.targetAlignment required');
        const binding = captureAlignment(request, refs, snapshot);
        stagePart(() => alignment!.submit(binding));
      },
      set(state, next) {
        check();
        if (!initializers.has(state)) throw new TypeError('[Authoring] expected an owned state');
        const nextValue = snapshot(next);
        checkConstrainedStateValue(state, nextValue);
        writes.set(state, nextValue);
        if (dependencies?.has(state)) readRevision++;
      },
      emit(event, data) {
        check();
        const name = events.get(event);
        if (name === undefined) throw new TypeError('[Authoring] foreign event');
        const stageEvent = methodObservers ? stagePart : stage;
        if (data === undefined) {
          stageEvent(() => runtime.expose.emit(name));
          return;
        }
        const captured = snapshot(data);
        const payload = legacyEvents.has(event) ? structuredClone(captured) : captured;
        stageEvent(() => runtime.expose.emit(name, payload));
      },
      start(task, ...args) {
        groups.get(task).start(stage, snapshot(args) as typeof args);
      },
      cancel(task) {
        groups.get(task).cancel(stage);
      },
      focusSelf(options?: FocusRequestOptions) {
        check();
        if (!coreFocusStates.size) {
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
      refs,
      check,
      bindReply,
      publish(result?: unknown, shouldEmit?: () => boolean, legacyRequest = false) {
        check();
        open = false;
        // 旧同步请求先一起发布状态和 Context，提交成功后再交付后续通知。
        if (legacyRequest) {
          const published = publish(writes, [], result, false, undefined, local?.writes);
          if (!alive || published.status !== 'committed') return published;
          return publish(new Map(), effects, result, false, shouldEmit);
        }
        return publish(writes, effects, result, false, shouldEmit, local?.writes);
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
      scheduleDelay: (ms, cb) => scheduleTaskDelay(ms, cb, invokeInCallbackScope),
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
    for (const [key, { name, spec }] of inputs) {
      const previous = cells.get(key);
      const next = inputValue(name, spec, raw, previous, resolved);
      writes.set(key, next);
      const pair = controlled.get(key);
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
    for (const [key, { name, spec }] of inputs) {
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
      writes.set(key, next);
    }
    return writes;
  }
  function consumeContext<T>(
    key: ContextKey<T>,
    optional: boolean,
    op: string,
    synchronous = false
  ): ConsumedContext<T> {
    ensureSetup(op);
    assertContextKey(key, op);
    const field = make<ConsumedContext<T>>();
    consumed.set(field, { key, optional });
    contextTracker.track(key);
    const off = def.context.trySubscribeAncestor(key, (run) => {
      if (!alive) return;
      const next = readConsumed(key, optional, run);
      const project = () => publish(new Map([[field, next]]), []);
      // 同步部件方法允许调用方在返回前读取新的投射，观察者仍走原有队列。
      observeDelivery(synchronous && isActive() ? project() : dispatch(project));
    });
    if (typeof off === 'function') disposers.push(off);
    return field;
  }
  function readConsumed(key: HostKey, optional: boolean, run: RunHandle<PropsBaseType>) {
    const next = providedContextValue(run.context.tryReadAncestor(key));
    if (optional)
      return next === CONTEXT_MISSING
        ? OPTION_NONE
        : Object.freeze({ kind: 'some' as const, value: snapshot(next) });
    if (next === CONTEXT_MISSING)
      throw new Error(
        `[Authoring] required Context unavailable: ${key.debugName} (provider missing)`
      );
    return snapshot(next);
  }
  function collectConsumed(run: RunHandle<PropsBaseType>, writes: Changes) {
    for (const [field, { key, optional }] of consumed)
      writes.set(field, readConsumed(key, optional, run));
  }
  function syncConsumed(run: RunHandle<PropsBaseType>) {
    if (!alive || !consumed.size) return;
    const writes: Changes = new Map();
    collectConsumed(run, writes);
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

  function installFocusScope(options: FocusScopeOptions): FocusScopeViewHandle {
    claimSingletonCap('focusScope');
    return layerOf('focusScope').focusScope(options);
  }

  function installFocusRoving(options: FocusRovingOptions = {}): FocusRoving {
    claimSingletonCap('focusRoving');
    const roving = (facades.focus as FocusRuntimeFacade | undefined)?.getRoving();
    return createFocusRoving(options, { roving, isCoreHandle, addSync, resolveInput });
  }

  function fact<V>(state?: ObservedStateHandle<V, PropsBaseType>): ReadHandle<V> {
    const handle = make<ReadHandle<V>>();
    cells.set(handle, state?.get() ?? false);
    if (state) {
      bridgedStates.set(handle, state);
      facts.push(() => cells.set(handle, state.get()));
      disposers.push(
        state.watch((_run, event) => {
          if (alive && event.type === 'next')
            observeDelivery(dispatch(() => publish(new Map([[handle, event.next]]), [])));
        })
      );
    }
    return handle;
  }
  function installFocusable(): Focusable {
    ensureSetup('asFocusable');
    const focusable = (facades.focus as FocusRuntimeFacade | undefined)?.getFocusable();
    installedFocusable = focusable;
    const focused = fact(focusable?.focused) as Focusable['focused'];
    const focusVisible = fact(focusable?.focusVisible) as Focusable['focusVisible'];
    const focusSelf = make<Focusable['focusSelf']>();
    const blurSelf = make<Focusable['blurSelf']>();
    coreFocusStates.add(focused).add(focusVisible);
    commands.set(focusSelf, (options?: unknown) =>
      focusable?.focusSelf(options as FocusRequestOptions | undefined)
    );
    commands.set(blurSelf, () => focusable?.blur());
    const navigation: boolean[] = [];
    let rovingConfigured = false;
    const syncNavigation = () => {
      const [participates, selected, active] = navigation;
      if (!rovingConfigured && participates == null) return;
      const enabled =
        !focusDisabled && participates !== false && (!rovingConfigured || (active ?? !!selected));
      focusable?.setNavParticipation(enabled ? 'auto' : 'none');
      if (rovingConfigured)
        focusable?.setRovingStatus({ selected, active: active == null ? undefined : enabled });
    };
    const syncOption = (key: number, input?: boolean | ReadHandle<boolean>) =>
      input !== undefined &&
      addSync(
        (read) => Boolean(resolveInput(read, input)),
        (next) => {
          navigation[key] = next as boolean;
          syncNavigation();
        }
      );
    return Object.freeze({
      focused,
      focusVisible,
      focusSelf,
      blurSelf,
      configure(options: {
        disabled: boolean | ReadHandle<boolean>;
        participates?: boolean | ReadHandle<boolean>;
        scopeEntry?: boolean;
      }) {
        ensureSetup('asFocusable.configure');
        if (!options || !Object.hasOwn(options, 'disabled'))
          throw new TypeError('[Authoring] asFocusable().configure requires { disabled }');
        syncOption(0, options.participates);
        if (options.scopeEntry) focusable?.configure({ scopeEntry: true });
        addSync(
          (read) => Boolean(resolveInput(read, options.disabled)),
          (disabled) => {
            focusable?.setDisabled((focusDisabled = disabled as boolean));
            syncNavigation();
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
        syncOption(1, options.selected);
        syncOption(2, options.active);
      },
    });
  }

  function installAccessible(): Accessible {
    ensureSetup('asAccessible');
    const a11y = facades.a11y as AccessibleHandle | undefined;
    const relationPort = (activeContext?.ports as Record<string, unknown> | undefined)?.a11y as
      | { setRelation(key: string, spec: A11yRelationSpec): void }
      | undefined;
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
      id: createAccessibleId(
        a11y,
        ensureSetup,
        isOwnedReadHandle,
        bridgeA11yString,
        typeof def.state?.string === 'function'
      ),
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
              })
            | {
                kind: 'partGroup';
                family: AnatomyFamily<R>;
                role: string;
                keys: ReadHandle<readonly string[]>;
                includeSelf?: true;
              };
          mode?: 'replace' | 'append';
        }
      ) {
        ensureSetup('asAccessible.relation');
        const target = spec.target;
        if (
          typeof target === 'object' &&
          target !== null &&
          'kind' in target &&
          target.kind === 'partGroup'
        ) {
          if (declaredRelations.has(key))
            throw new Error('[Authoring] an ordered part relation owns its complete group');
          if (key !== 'labelledBy' && key !== 'describedBy' && key !== 'controls')
            throw new Error('[Authoring] an ordered part group requires a list-valued relation');
          if (spec.mode === 'replace')
            throw new Error('[Authoring] part relationships append owned tokens');
          if (
            target.includeSelf !== undefined &&
            (target.includeSelf !== true ||
              key !== 'labelledBy' ||
              !claimedRoles.has(target.family))
          )
            throw new Error('[Authoring] an ordered label group may append its claimed source');
          if (!isOwnedReadHandle(target.keys))
            throw new TypeError(
              '[Authoring] ordered part keys require an owned text-list read handle'
            );
          declaredRelations.add(key);
          groupRelations.add(key);
          if (!a11y) return;
          if (!relationPort)
            throw new Error(
              '[Authoring] ordered part relationships require the A11y relation port'
            );
          const group = {
            kind: 'partGroup' as const,
            family: target.family,
            role: target.role,
            ...(target.includeSelf === true ? { includeSelf: true as const } : {}),
          };
          a11y.relation(key, { target: { ...group, keys: [] }, mode: 'append' });
          addSync(
            (read) => read.get(target.keys),
            (keys) =>
              relationPort.setRelation(key, {
                target: { ...group, keys: keys as readonly string[] },
                mode: 'append',
              })
          );
          return;
        }
        if (groupRelations.has(key))
          throw new Error('[Authoring] an ordered part relation owns its complete group');
        declaredRelations.add(key);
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
      state(
        key: AccessibleStateKey,
        value: ReadHandle<unknown>,
        options?: { when: ReadHandle<boolean> }
      ) {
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
        const spec = AUTHORING_ACCESSIBLE_STATE_SPECS[stateKey];
        const when = options?.when;
        if (options !== undefined) {
          if (
            spec.kind !== 'finite-number' &&
            spec.kind !== 'text' &&
            key !== 'orientation' &&
            key !== 'multiSelectable'
          )
            throw new TypeError(`[Authoring] accessible.state(${key}) cannot be conditional`);
          if (!isOwnedReadHandle(when))
            throw new TypeError('[Authoring] accessible.state when requires an owned read handle');
        }
        declaredAccessibleStates.add(stateKey);
        const enabled = (read: ReadContext) => {
          const active = when ? read.get(when) : true;
          if (typeof active !== 'boolean')
            throw new TypeError('[Authoring] accessible.state when requires a boolean');
          return active;
        };
        // 布尔状态的 false 是有效值，撤下该属性必须通过独立的条件句柄。
        const guardedBoolean = when && spec.kind === 'boolean';
        const compute = (read: ReadContext) => {
          if (!guardedBoolean && !enabled(read)) return '';
          return projectAccessibleStateValue(stateKey, read.get(value));
        };
        const createBridge = () => {
          if (!a11y) return;
          const name = () => `__authoring_a11y_${stateKey}_${bridgeSeq++}`;
          if (spec.kind === 'boolean') return def.state?.bool?.(name(), false);
          if (spec.kind === 'enum' || spec.kind === 'bool-or-enum') {
            const allowEmpty = spec.kind === 'enum' && 'allowEmpty' in spec && spec.allowEmpty;
            const fallback = allowEmpty ? '' : spec.kind === 'enum' ? spec.values[0] : 'false';
            const options = allowEmpty ? [...spec.values, ''] : [...spec.values];
            return def.state?.string?.(name(), fallback, { options });
          }
          if (spec.kind === 'text' || spec.kind === 'finite-number')
            return def.state?.string?.(name(), '');
          return def.state?.numberDiscrete?.(name(), 0);
        };
        const bridge = createBridge();
        const guard = guardedBoolean
          ? def.state?.bool?.(`__authoring_a11y_when_${bridgeSeq++}`, false)
          : undefined;
        if (guard) addSync(enabled, (next) => setCoreState(guard, next));
        if (bridge)
          a11y?.state<boolean | string | number>(
            stateKey,
            bridge,
            guard ? { when: guard } : undefined
          );
        addSync(compute, (next) => {
          if (bridge) setCoreState(bridge, next);
        });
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
      action(
        key: 'activate',
        actionHandle: ActionHandle<[], void>,
        route?: { readonly event: 'press.commit' }
      ) {
        ensureSetup('asAccessible.action');
        if (key !== 'activate')
          throw new TypeError('[Authoring] asAccessible().action requires activate');
        actions.get(actionHandle);
        if (route !== undefined) {
          if (
            route?.event !== 'press.commit' ||
            Object.keys(route).length !== 1 ||
            !localPressActions?.has(actionHandle)
          )
            throw new TypeError(
              '[Authoring] accessible.action requires a matching local press.commit binding'
            );
          a11y?.action('activate', { event: route.event });
          return;
        }
        const eventName = events.values().next().value;
        a11y?.action('activate', eventName ? { event: eventName } : {});
      },
    });
  }

  function installTrigger(): void {
    ensureSetup('asTrigger');
    activeContext?.rt?.register?.('asTrigger', { privileged: true, mode: 'once' });
    (facades['as-trigger'] as TriggerRuntimeFacade | undefined)?.apply();
  }

  function installControlLabel(): ControlLabel {
    ensureSetup('asControlLabel');
    const facade = facades['control-label'] as ControlLabelFacade | undefined;
    return Object.freeze({
      label(
        options: {
          naming: boolean | ReadHandle<boolean>;
          activation: boolean | ReadHandle<boolean>;
        },
        pair?: ControlLabelAnatomyPair
      ) {
        ensureSetup('asControlLabel.label');
        validateLabelPair(pair, claimedRoles, 'label');
        if (declaredControlLabel) {
          throw new Error('[Authoring] duplicate asControlLabel().label declaration');
        }
        const compute = labelOptions(options, isOwnedReadHandle);
        declaredControlLabel = true;
        const handle = facade?.label(pair);
        if (handle) {
          addSync(compute, (next) => {
            const resolved = next as { naming: boolean; activation: boolean };
            handle.sync({ naming: resolved.naming, activation: resolved.activation });
          });
        } else {
          addSync(compute, () => undefined);
        }
      },
      target(actionHandle: ActionHandle<[], void>, pair?: ControlLabelAnatomyPair) {
        ensureSetup('asControlLabel.target');
        validateLabelPair(pair, claimedRoles, 'target');
        actions.get(actionHandle);
        facade?.target((_run, request) => {
          const isCurrent = () =>
            !focusDisabled &&
            !(request && typeof request.isCurrent === 'function' && !request.isCurrent());
          if (!isCurrent()) return;
          // The focus and the action are one step: what reacts to the focus sees what the action did.
          observeDelivery(
            dispatch(() => {
              if (installedFocusable && !focusDisabled) {
                installedFocusable.focusSelf({
                  reason: request?.source === 'pointer' ? 'pointer' : 'programmatic',
                });
              }
              if (!isCurrent()) return { status: 'committed', value: undefined };
              return runSegment<[], void>(isCurrent, actionHandle, []);
            })
          );
        }, pair);
      },
    });
  }

  let alignment: ReturnType<typeof createAuthoringAlignment> | undefined;
  let onAlignment: ActionHandle<[TargetAlignmentStatus], void> | undefined;
  let overlayFamily: import('./anatomy').AnatomyFamily | undefined;
  let layer: AuthoringLayer | undefined;
  // Only the overlay module knows how to run a layer, so a part without one does not carry it.
  const layerOf = (input: keyof AuthoringLayer): AuthoringLayer => {
    if (layer && typeof layer[input] === 'function') return layer;
    const overlay = facades.overlay as OverlayRuntimeFacade | undefined;
    const host = {
      def,
      motionSettled: (done: () => void) => motionSettled(facades.feedback, done),
      focus: facades.focus as FocusRuntimeFacade | undefined,
      hasRole: (family: AnatomyFamily, role: string) =>
        Object.hasOwn(getAnatomyRoles(family as never) ?? {}, role),
      resolve: resolveInput as never,
      read: () => readView(),
      sync: (compute: (read: ReadContext) => unknown, apply: (value: unknown) => void) =>
        addSync(compute, apply, true),
      preference: definition.meta.preference,
      run: () => runtime,
      withdrawAlignment: () => alignment?.withdraw(),
      deliver: <T extends DismissReason | PresenceSample>(
        action: ActionHandle<[T], void>,
        value: T
      ) => observeDelivery(submit(action, value)),
    };
    if (overlay) return (layer = overlay.createLayer(host));
    if (input === 'presence') {
      const create = createRegisteredCorePresenceLayer({
        ...host,
        schedule: (milliseconds, callback) => taskHost().scheduleDelay!(milliseconds, callback),
      });
      if (create) return (layer = create);
    }
    throw new TypeError(`[Authoring] view.${input} needs the overlay module`);
  };
  let decorations: Set<OwnedDecorationTarget> | undefined;
  const ownedDecoration = (target: OwnedDecorationTarget | undefined) => {
    if (!target || !decorations?.has(target) || (!declaring && !alive))
      throw new TypeError('[Authoring] expected a live decoration owned by this instance');
    return target;
  };
  const geometry = createViewGeometryInstaller(
    () => claimSingletonCap('geometry'),
    (handle) => actions.get(handle),
    facades.positioning as GeometryRuntimeFacade | undefined,
    resolveInput,
    addSync,
    (sample, onSample) => alive && observeDelivery(submit(onSample, sample)),
    () => viewPhase === 'mounted'
  );
  const callbackLists = new Map<string, CallbackList<readonly unknown[]>>();
  const definition: Definition = {
    callbacks<Args extends readonly unknown[]>(name: string): CallbackList<Args> {
      ensureSetup('callbacks');
      const existing = callbackLists.get(name);
      if (existing) return existing as CallbackList<Args>;
      const subscribers = new Set<(run: ActionContext, ...args: Args) => void>();
      const channel: CallbackList<Args> = {
        subscribe(callback) {
          ensureSetup('callbacks.subscribe');
          if (typeof callback !== 'function') return false;
          subscribers.add(callback);
          return true;
        },
        dispatch(run, ...args) {
          for (const callback of subscribers) callback(run, ...args);
        },
      };
      callbackLists.set(name, channel as CallbackList<readonly unknown[]>);
      disposers.push(() => subscribers.clear());
      return channel;
    },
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
        overlayFamily = options.family;
        return layerOf('overlay').overlay(options as Parameters<ViewDefinition['overlay']>[0]);
      },
      positioning(options) {
        claimSingletonCap('positioning');
        if (!options) throw new TypeError('[Authoring] view.positioning requires options');
        if ((options.x !== undefined) !== (options.y !== undefined))
          throw new TypeError('[Authoring] view.positioning requires x and y together');
        if (options.onSample !== undefined) actions.get(options.onSample);
        if (options.targetAlignment !== undefined) {
          actions.get(options.targetAlignment);
          onAlignment = options.targetAlignment;
        }
        layerOf('positioning').positioning(options);
      },
      boundary(options) {
        claimSingletonCap('boundary');
        const action = options?.onFocusOutside;
        if (action !== undefined) {
          if (Object.keys(options).length !== 1)
            throw new TypeError('[Authoring] onFocusOutside excludes dismissal options');
          actions.get(action);
          const boundary = (
            facades.boundary as { getBoundary(): BoundaryHandle } | undefined
          )?.getBoundary();
          if (!boundary)
            throw new TypeError('[Authoring] onFocusOutside needs the boundary module');
          boundary.observe('focus.move');
          disposers.push(
            boundary.subscribeOutside((event) => {
              if (viewPhase === 'mounted' && event.observation === 'focus.move')
                observeDelivery(submit(action));
            })
          );
          return;
        }
        if (!options || options.onDismiss === undefined)
          throw new TypeError('[Authoring] view.boundary requires onDismiss');
        actions.get(options.onDismiss);
        layerOf('boundary').boundary(options);
      },
      focusScope: installFocusScope,
      contextMenuInput(options) {
        claimSingletonCap('contextMenuInput');
        if (!options || typeof options !== 'object')
          throw new TypeError('[Authoring] view.contextMenuInput requires options');
        if (!options.anatomy || !getAnatomyRoles(options.anatomy as never))
          throw new TypeError(
            '[Authoring] view.contextMenuInput anatomy must come from createAnatomyFamily'
          );
        const roles = getAnatomyRoles(options.anatomy as never) ?? {};
        if (typeof options.inputRole !== 'string' || !Object.hasOwn(roles, options.inputRole))
          throw new TypeError(
            '[Authoring] view.contextMenuInput inputRole must belong to the anatomy family'
          );
        actions.get(options.onIntent);
        const positioning = facades.positioning as
          | { declareContextMenuInput?(): ContextMenuInputHandle }
          | undefined;
        const handle = positioning?.declareContextMenuInput?.();
        if (!handle) return;
        handle.configure({ anatomy: options.anatomy, inputRole: options.inputRole });
        handle.on((_run, intent) => {
          if (!alive) return false;
          const result = submit(options.onIntent, intent);
          if (result.status === 'queued') {
            void result.completion;
            return false;
          }
          observeDelivery(result);
          return result.status === 'committed' && result.value === true;
        });
        addSync(
          (read) => Boolean(resolveInput(read, options.disabled ?? false)),
          (disabled) => handle.sync({ disabled: Boolean(disabled) })
        );
      },
      focusRoving: installFocusRoving,
      focusEntry(options = {}) {
        claimSingletonCap('focusEntry');
        const entry = (facades.focus as FocusRuntimeFacade | undefined)?.getEntry();
        if (!entry) return;
        const { strategy, fallback, disabled } = options;
        entry.configure({
          ...(strategy !== undefined ? { strategy } : {}),
          ...(fallback !== undefined ? { fallback } : {}),
          disabled: disabled === undefined || isCoreHandle(disabled) || Boolean(disabled),
        });
        if (disabled !== undefined) {
          addSync(
            (read) => Boolean(resolveInput(read, disabled)),
            (value) => entry.setDisabled(Boolean(value))
          );
        }
      },
      geometry(options) {
        geometry.install(options);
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
            ...(options.originRole !== undefined ? { originRole: options.originRole } : {}),
            ...(options.deltaBasisRole !== undefined
              ? { deltaBasisRole: options.deltaBasisRole }
              : {}),
          });
        }
        // The axis of the configuration in force, which is also the axis of its samples.
        let mode = isCoreHandle(options.mode) ? 'horizontal' : (options.mode as AxisMode);
        let last: AxisSample | undefined;
        let axisSessionEpoch = 0;
        axis.on((_run, sample) => {
          if (!alive) return;
          if (sample.phase === 'start' || sample.phase === 'cancel') axisSessionEpoch++;
          let normalized: AxisSample;
          if (sample.phase === 'cancel') {
            // A host cancels only a contact that it started.
            if (!last) return;
            const { reason } = sample;
            normalized = Object.freeze({
              ...last,
              phase: 'cancel',
              reason,
              deltaX: 0,
              deltaY: 0,
              layoutProgress: -1,
            });
          } else {
            const along = mode === 'vertical' ? undefined : sample;
            const across = mode === 'vertical' ? sample : sample.cross;
            normalized = Object.freeze({
              generation: 0,
              revision: 0,
              phase: sample.phase,
              reason: '',
              ratioX: along?.position ?? 0,
              ratioY: across?.position ?? 0,
              deltaX: along?.delta ?? 0,
              deltaY: across?.delta ?? 0,
              totalX: along?.totalDelta ?? 0,
              totalY: across?.totalDelta ?? 0,
              velocityX: along?.velocity ?? 0,
              velocityY: across?.velocity ?? 0,
              layoutProgress: sample.layoutProgress ?? -1,
              originIndex: sample.originIndex ?? -1,
              ...sample.contact,
            });
          }
          last = normalized;
          if (sample.phase === 'end') {
            const sessionAtEnd = axisSessionEpoch;
            observeDelivery(
              submitWithGuard(() => sessionAtEnd === axisSessionEpoch, options.onSample, normalized)
            );
            return;
          }
          // A host cancels a contact also while the part leaves its Anatomy, so this ends work.
          const cancels = sample.phase === 'cancel';
          observeDelivery(
            dispatch(() =>
              runSegment<[AxisSample], void>(
                undefined,
                options.onSample,
                [normalized],
                viewGeneration,
                false,
                cancels
              )
            )
          );
        });
        let lastEpoch: number | undefined;
        addSync(
          (read) => ({
            axis: resolveInput(read, options.mode) as AxisMode,
            direction: resolveInput(read, options.direction ?? 'ltr') as 'ltr' | 'rtl',
            activation: options.activation ?? 'immediate',
            contactBasis: resolveInput(read, options.contactBasis ?? 'preserve-start'),
            disabled: Boolean(resolveInput(read, options.disabled ?? false)),
            readOnly: Boolean(resolveInput(read, options.readOnly ?? false)),
            reverse: Boolean(resolveInput(read, options.reverse ?? false)),
            epoch: Number(resolveInput(read, options.epoch ?? 0)),
          }),
          (next) => {
            const { epoch, ...cfg } = next as {
              axis: AxisMode;
              direction: 'ltr' | 'rtl';
              activation: 'immediate' | 'directional';
              contactBasis: 'preserve-start' | 'cancel-on-extent-change';
              disabled: boolean;
              readOnly: boolean;
              reverse: boolean;
              epoch: number;
            };
            const epochChanged = lastEpoch !== undefined && epoch !== lastEpoch;
            lastEpoch = epoch;
            if (epochChanged) axis.sync({ disabled: true });
            if (cfg.axis !== mode) {
              // A gesture on the old axis ends before samples describe the new one.
              axis.sync({ disabled: true });
              mode = cfg.axis;
            }
            axis.sync({ ...cfg, disabled: !alive || cfg.disabled });
          }
        );
      },
      scroll(options: any): any {
        claimSingletonCap('scroll');
        const scroll = facades.scroll as AuthoringScroll | undefined;
        const scrollbarsOf = (family: object, scope: object) =>
          claimedRoles.has(family) && [...consumed.values()].some((e) => e.key === scope)
            ? getAnatomyScrollbars(family)
            : undefined;
        if (!scroll) throw new Error('[Authoring] scroll unavailable');
        const facts = scroll.declare(options, fact, scrollbarsOf);
        if (options.mode === 'both') return facts;
        if (
          (options.mode === 'vertical' || options.mode === 'horizontal') &&
          options.follow === undefined &&
          (options.preserveAnchor === undefined || options.preserveAnchor === false) &&
          (options.projection === undefined || options.projection === 'system')
        )
          adapterWindowAxis = options.mode;
        const { mode, preserveAnchor = false } = options as {
          mode: ScrollAxis | ReadHandle<ScrollAxis>;
          preserveAnchor?: boolean | ReadHandle<boolean>;
        };
        const axisOf = (read: ReadContext) => {
          const axis = resolveInput(read, mode);
          if (axis !== 'horizontal' && axis !== 'vertical')
            throw new TypeError('[Authoring] scroll mode must be horizontal or vertical');
          return axis;
        };
        if (isCoreHandle(mode) || isCoreHandle(preserveAnchor))
          addSync(
            (read) => ({
              axis: axisOf(read),
              preserveAnchor: Boolean(resolveInput(read, preserveAnchor)),
            }),
            (next) => {
              const now = next as { axis: ScrollAxis; preserveAnchor: boolean };
              scroll.follow(now.axis, now.preserveAnchor);
            }
          );
        // After the writes of the action.
        const later = (name: string, effect: Effect) => {
          if (!acting) throw new Error(`[Authoring] scroll.${name} requires an action`);
          acting(effect);
        };
        const surface = scroll.getSurface();
        const handle = createScrollViewHandle(surface, facts, (position, smooth) =>
          // Along the axis that the action chose.
          later('moveTo', () =>
            scroll.moveTo(axisOf(readView(new Map(), () => true)), position, smooth)
          )
        );
        if (options.follow === undefined) return handle;
        const state = fact(surface.endFollow.state);
        const following = make<DerivedHandle<boolean>>();
        // Before its first layout the surface is about to go to its end.
        derivations.set(following, (read: ReadContext) => read.get(state) !== 'paused');
        return Object.freeze({
          ...handle,
          atEnd: fact(surface[mode as ScrollAxis].atEnd),
          following,
          toEnd: () => later('toEnd', () => scroll.toEnd()),
          pauseFollowing: () => later('pauseFollowing', () => scroll.pauseFollowing()),
        });
      },
      window(options) {
        claimSingletonCap('window');
        if (!options || !isCoreHandle(options.keys) || options.itemExtent === undefined)
          throw new TypeError('[Authoring] view.window requires keys and itemExtent');
        if (options.onSample !== undefined) actions.get(options.onSample);
        if (host?.target === 'web-components') adapterWindow = options;
      },
      presence(options) {
        claimSingletonCap('presence');
        if (!options || options.present === undefined)
          throw new TypeError('[Authoring] view.presence requires present');
        if (options.onSample !== undefined) actions.get(options.onSample);
        return createPresenceViewHandle(layerOf('presence'), options);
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
      hitParticipation: createHitParticipationInstaller({
        claim: () => claimSingletonCap('hitParticipation'),
        getHit: () =>
          (
            facades['hit-participation'] as HitParticipationRuntimeFacade | undefined
          )?.getHitParticipation(),
        disposers,
        addSync,
        ensureSetup,
        lifecycle: def.lifecycle,
        isAlive: () => alive,
      }),
      motion(options) {
        claimSingletonCap('motion');
        declareMotion(options, facades.feedback, resolveInput, addSync);
      },
    },
    native: {
      link(options) {
        claimSingletonCap('native.link');
        const handle = (
          facades['native-link'] as
            | { declare(): import('./native-link').NativeLinkHandle }
            | undefined
        )?.declare();
        if (!handle) return;
        const { onNavigate } = options;
        handle.on('navigate', (_run, event) => {
          if (alive) observeDelivery(submit(onNavigate, event));
        });
        addSync(
          (read) => ({
            href: String(resolveInput(read, options.href)),
            target: String(resolveInput(read, options.target)),
            rel: String(resolveInput(read, options.rel)),
            disabled: Boolean(resolveInput(read, options.disabled)),
          }),
          (next) => handle.sync(next as import('./native-link').NativeLinkConfig)
        );
      },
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
        const setSelection = make<Handle<'text-select'>>();
        commands.set(setSelection, (anchor?: unknown, focus?: unknown) =>
          handle ? handle.setSelection(anchor as number, focus as number) : false
        );
        if (!handle) return Object.freeze({ resetValue, setSelection });
        nativeControlHosted = true;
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
        // Control bindings are declared at setup. Only resolve declared inputs on edits.
        const fields = TEXT_CONTROL_SYNC_FIELDS.filter(([key]) => options[key] !== undefined);
        addSync(
          (read) => {
            const val = options.value
              ? read.get<string | Presence<string>>(options.value)
              : undefined;
            const patch: Record<string, unknown> =
              typeof val === 'string'
                ? { valueMode: 'controlled', value: val }
                : val?.kind === 'present'
                  ? { valueMode: 'controlled', value: val.value }
                  : val
                    ? { valueMode: 'uncontrolled' }
                    : {};
            for (const [key, mode] of fields) {
              const raw = options[key];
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
        return Object.freeze({ resetValue, setSelection });
      },
      imageView(options) {
        claimNativeControl('image-view');
        if (!options || options.src === undefined)
          throw new TypeError('[Authoring] native.imageView requires src');
        if (options.onStatus !== undefined) actions.get(options.onStatus);
        const handle = (facades['image-view'] as ImageViewRuntimeFacade | undefined)?.declare();
        if (!handle) return;
        nativeControlHosted = true;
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
        const requests = roles[config.role]?.requests;
        if (requests) {
          requestNames ??= new Set();
          for (const name of Object.keys(requests)) requestNames.add(name);
        }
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
                    const outer = acting;
                    acting = tx.stagePart;
                    try {
                      callback(
                        tx.run,
                        roles[role]!.wrapOrderedParts<R[K]>(
                          rawParts,
                          tx.stagePart,
                          snapshot,
                          tx.check,
                          tx.bindReply,
                          tx.refs?.family === family ? tx.refs.parts : undefined
                        )
                      );
                      return tx.publish();
                    } finally {
                      acting = outer;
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
              fromHost(() =>
                observeDelivery(
                  dispatch(() =>
                    publish(new Map([[handle as object, readPreferenceValue(key, runtime)]]), [])
                  )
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
      if (!spec) throw new TypeError('[Authoring] rule requires a condition');
      const { when } = spec;
      const hasStyle = 'style' in spec && spec.style !== undefined;
      const hasMaterial = 'material' in spec && spec.material !== undefined;
      if (hasStyle === hasMaterial)
        throw new TypeError('[Authoring] rule requires either style or material');
      const target = 'target' in spec ? ownedDecoration(spec.target) : undefined;
      if (target && !hasStyle) throw new TypeError('[Authoring] only style rules accept targets');
      if (hasStyle) {
        const style = spec.style as StyleHandle;
        const copied: StyleHandle = { kind: style.kind, tokens: [...style.tokens] };
        if (typeof when !== 'function') {
          if (!initializers.has(when))
            throw new TypeError('[Authoring] style rule requires an owned state or predicate');
          styleConditions.add(when);
        } else if (when.length === 0) {
          if (Boolean(when(undefined as never))) {
            if (target) def.feedback.style.to(target).use(copied);
            else def.feedback?.style?.use?.(copied);
          }
          return;
        }
        if (def.state?.bool && def.rule) {
          const existing = bridgedStates.get(when) as OwnedStateHandle<boolean> | undefined;
          const active = existing ?? def.state.bool(`__authoring_rule_style_${bridgeSeq++}`, false);
          if (typeof when === 'function') {
            addSync(
              (read) => Boolean(when(read)),
              (matched) => setCoreState(active, matched)
            );
          } else if (!existing) {
            bridgedStates.set(when, active);
            linkBridgedState(when, active, true);
          }
          def.rule({
            when: (w) => w.state(active).eq(true),
            intent: (i) =>
              target ? i.feedback.style.to(target).use(copied) : i.feedback.style.use(copied),
          });
        }
      } else {
        if (typeof when !== 'function')
          throw new TypeError('[Authoring] material rule requires a predicate');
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
          materialRuleSyncs.push({ when, active });
        }
      }
    },
    props: {
      define<const S extends object & { [F in keyof S]: Field }>(schema: S): Props<S> {
        const fields: Record<string, object> = Object.create(null);
        for (const [name, spec] of Object.entries(schema as Record<string, Field>)) {
          if (inputNames.has(name)) throw new TypeError(`[Authoring] duplicate input ${name}`);
          if (spec.optional && 'default' in spec && spec.default !== undefined)
            throw new TypeError(`[Authoring] Optional prop ${name} cannot declare a default`);
          let normalizedSpec: Field = spec;
          if (spec.type === 'object' && spec.fields !== undefined) {
            const schema = snapshot(spec.fields) as typeof spec.fields;
            if (!schema || typeof schema !== 'object' || Array.isArray(schema))
              throw new TypeError(`[Authoring] invalid fields for ${name}`);
            for (const [key, field] of Object.entries(schema)) {
              if (
                !field ||
                !['boolean', 'string', 'number', 'string-list', 'number-list'].includes(
                  field.type
                ) ||
                (field.optional !== undefined && typeof field.optional !== 'boolean') ||
                Object.keys(field).some((k) => k !== 'type' && k !== 'optional')
              )
                throw new TypeError(`[Authoring] invalid field ${name}.${key}`);
            }
            normalizedSpec = { ...spec, fields: schema };
          }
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
              constraints?: unknown;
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
            if (
              rawSpec.empty === 'accept' &&
              (rawSpec.type !== 'number' || rawSpec.constraints !== undefined)
            ) {
              throw new TypeError(
                `[Authoring] prop ${name} with empty: 'accept' requires a number without constraints`
              );
            }
            if (!rawSpec.optional && rawSpec.default === undefined) {
              throw new TypeError(
                `[Authoring] prop ${name} with empty: '${rawSpec.empty}' requires a default`
              );
            }
            const d = rawSpec.default;
            if (!rawSpec.optional && !defaultMatchesFieldType(rawSpec.type, d, rawSpec.options)) {
              throw new TypeError(
                `[Authoring] prop ${name} default is invalid for empty: '${rawSpec.empty}'`
              );
            }
          }
          const key = make<object>();
          fields[name] = key;
          inputNames.add(name);
          inputs.set(key, { name, spec: normalizedSpec });
          const defaults = 'default' in normalizedSpec ? { default: normalizedSpec.default } : {};
          const empty = normalizedSpec.empty === undefined ? {} : { empty: normalizedSpec.empty };
          // A host cannot supply undefined as a value of an optional field: it means omitted.
          // With empty: 'fallback' it is an empty value, which keeps the last accepted one.
          const omission =
            (normalizedSpec.optional && normalizedSpec.empty === undefined) ||
            normalizedSpec.empty === 'accept'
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
      provide(key, compute, options) {
        ensureSetup('context.provide');
        assertContextKey(key, 'context.provide');
        def.context.provide(key, { [CONTEXT_ENVELOPE]: 1 });
        if (options?.selfRead) def.context.subscribe(key, () => {});
        contextTracker.track(key);
        providers.push({ key, compute });
      },
      consume<T>(key: ContextKey<T>, options?: { synchronous: boolean }) {
        return consumeContext(key, false, 'context.consume', options?.synchronous);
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
      query(name, compute) {
        claimExposeName(name);
        registerMethod(name, () => (alive ? compute(readView(undefined, () => alive)) : undefined));
      },
      method(name: string, command: Handle<string>, options?: { disposed?: unknown }) {
        claimExposeName(name);
        const invoke = commands.get(command);
        if (!invoke) {
          const action = command as ActionHandle<unknown[], unknown>;
          actions.get(action);
          const fallback = options?.disposed === undefined ? undefined : snapshot(options.disposed);
          const retired = () => (fallback === undefined ? undefined : structuredClone(fallback));
          registerMethod(name, (...args: unknown[]) => {
            if (!alive) return retired();
            // 首次挂载前提交的实例请求不属于可退役的视图。
            const created = viewPhase === 'detached' && viewGeneration === 0;
            const call = () =>
              runSynchronous(() => {
                const captured = args.map((arg) => (arg === undefined ? arg : snapshot(arg)));
                return runSegment(undefined, action, captured);
              });
            const result = isActive() ? call() : dispatch(call);
            if (result.status === 'effect-failed') throw result.errors[0];
            return result.status === 'committed' && (alive || created || fallback === undefined)
              ? result.value
              : retired();
          });
          return;
        }
        if (exposedCommands.has(command))
          throw new Error('[Authoring] command handle already exposed');
        exposedCommands.add(command);
        registerMethod(name, (...args: unknown[]) => (alive ? invoke(...args) : undefined));
      },
      action<A extends readonly unknown[], R>(
        name: string,
        action: ActionHandle<A, R>,
        options?: { legacyRequest?: true; disposed?: R }
      ) {
        claimExposeName(name);
        const legacyRequest = options?.legacyRequest === true;
        actions.get(action);
        registerMethod(name, (...args: A) => {
          if (!alive && options && 'disposed' in options) return options.disposed;
          const captured = snapshot(args) as A;
          const generation = viewGeneration;
          const result = dispatch(() => {
            if (!requestNames?.has(name))
              return runSegment(undefined, action, captured, viewGeneration, legacyRequest);
            if (generation !== viewGeneration) return { status: 'disposed' };
            const outcome = runSegment(undefined, action, captured);
            return outcome.status === 'committed' && (!alive || generation !== viewGeneration)
              ? { status: 'disposed' }
              : outcome;
          });
          if (legacyRequest && result.status === 'effect-failed')
            throwLegacyDeliveryError(result.errors);
          if (result.status === 'disposed' && options && 'disposed' in options)
            return options.disposed;
          // Disposal during delivery retires later work, but the action already committed.
          if (result.status !== 'committed') return result;
          return result.value !== undefined ? result.value : result;
        });
      },
      value<T>(name: string, value: T) {
        claimExposeName(name);
        def.expose.value(name, value);
        if (owner.capture && typeof value === 'function') owner.capture.methods[name] = value;
      },
      event<T>(name: string, options?: { legacyCopy: true }) {
        claimExposeName(name);
        const event = make<EventHandle<T>>();
        events.set(event, name);
        if (options?.legacyCopy) legacyEvents.add(event);
        def.expose.event(name, { payload: 'json', options: { delivery: 'propagate' } });
        return event;
      },
      state(name, handle) {
        claimExposeName(name);
        const existing = bridgedStates.get(handle);
        if (existing && def.expose?.state) {
          def.expose.state(name, existing as never);
          captureState(name, existing);
          return;
        }
        if (statePort && typeof def.state?.bool === 'function' && def.expose?.state) {
          const coreState = createCoreState(name, handle);
          if (coreState) {
            def.expose.state(name, coreState as never);
            captureState(name, coreState);
            if (initializers.has(handle)) bridgedStates.set(handle, coreState);
            linkBridgedState(handle, coreState, initializers.has(handle));
            return;
          }
        }
        const projection = createProjection(handle);
        projections.push(projection);
        def.expose.value(name, projection.value);
        if (owner.capture && !name.startsWith('__authoring_')) {
          owner.capture.stateHandles[name] = Object.freeze({
            ...projection.value,
            watch: (callback: (run: RunHandle<PropsBaseType>, event: unknown) => void) =>
              projection.value.subscribe((event) => {
                if (runtime) callback(runtime, event);
              }),
          });
        }
      },
      controlled(prop, request, local) {
        ensureSetup('expose.controlled');
        const input = inputs.get(prop);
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
        def.event.on(type as SemanticEventType, listen(type, action, response, owner.sourceName));
        if (type === 'press.commit') (localPressActions ??= new Set()).add(action);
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
      onMounted(action) {
        ensureSetup('lifecycle.onMounted');
        actions.get(action);
        mounted.push(action);
      },
      onUpdated(action) {
        ensureSetup('lifecycle.onUpdated');
        actions.get(action);
        updated.push(action);
      },
      onUnmounted(action) {
        ensureSetup('lifecycle.onUnmounted');
        actions.get(action);
        cleanup.add(action);
        def.lifecycle.onUnmounted(() => {
          releaseView();
          if (alive) observeDelivery(submit(action));
        });
      },
      onBeforeDispose(action) {
        ensureSetup('lifecycle.onBeforeDispose');
        actions.get(action);
        def.lifecycle.onBeforeDispose(() => {
          if (alive) observeDelivery(dispatch(() => runSegment<[], void>(undefined, action, [])));
        });
      },
    },
  };
  const owner: Installation = {
    def: definition,
    setPropDefaults: (defaults) => def.props.setDefaults(defaults),
    hooks: new Map(),
    active: new Set(),
    traits: {},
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
    const report = onAlignment;
    if (report) {
      if (!overlayFamily || !claimedRoles.has(overlayFamily))
        throw new TypeError('[Authoring] targetAlignment requires a claimed overlay family');
      alignment = createAuthoringAlignment(layer!, overlayFamily, (current, status) =>
        observeDelivery(
          dispatch(() =>
            current()
              ? runSegment(current, report, [status] as [TargetAlignmentStatus])
              : { status: 'disposed' }
          )
        )
      );
    }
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
      const accept = () => publish(next, []);
      const result = methodObservers ? runSynchronous(accept) : dispatch(accept);
      // The synchronous raw-prop setter keeps the legacy subscriber exception contract.
      if (result.status === 'effect-failed') throwLegacyDeliveryError(result.errors);
      observeDelivery(result);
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
      collectConsumed(run, writes);
      for (const [key, handle] of preferences) {
        writes.set(handle, readPreferenceValue(key, run));
      }
      for (const refresh of facts) refresh();
      let initializing = true;
      const read = readView(writes, () => initializing);
      try {
        for (const [key, initialize] of initializers) {
          const nextValue = snapshot(initialize(read));
          checkConstrainedStateValue(key, nextValue);
          writes.set(key, nextValue);
          readRevision++;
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
      if (!alive || viewPhase !== 'detached') return;
      const generation = viewGeneration;
      viewPhase = 'mounting';
      syncConsumed(run);
      if (!alive || generation !== viewGeneration) return;
      for (const entry of syncs) {
        if (!entry.interrupted) continue;
        entry.interrupted = false;
        entry.apply(entry.current);
        if (!alive || generation !== viewGeneration) return;
      }
      viewPhase = 'mounted';
      if (tasks.size) {
        epoch?.abort();
        epoch = new AbortController();
        for (const task of tasks.values()) task.bindView(epoch.signal);
      }
      // 先取出本代的焦点观察者，避免同步重挂时消费新视图的通知。
      for (const signal of mounted.concat(deferredFocusObservers.splice(0))) {
        observeDelivery(dispatch(() => runSegment<[], void>(undefined, signal, [], generation)));
      }
    });
    def.lifecycle.onUpdated?.((run) => {
      syncConsumed(run);
      for (const action of updated)
        if (alive) observeDelivery(dispatch(() => runSegment<[], void>(undefined, action, [])));
    });
    def.lifecycle.onUnmounted(releaseView);
    if (preferences.size > 0 && typeof rulePort?.registerExtension === 'function') {
      let samplingPreferences = false;
      rulePort.registerExtension({
        beforePlan() {
          if (!alive || !runtime || samplingPreferences) return undefined;
          const writes: Changes = new Map();
          for (const [key, handle] of preferences) {
            const next = readPreferenceValue(key, runtime);
            if (cells.get(handle) !== next) writes.set(handle, next);
          }
          if (!writes.size) return undefined;
          samplingPreferences = true;
          try {
            fromHost(() => observeDelivery(dispatch(() => publish(writes, []))));
          } finally {
            samplingPreferences = false;
          }
          return undefined;
        },
      });
    }
    def.lifecycle.onBeforeDispose(() => {
      alive = false;
      alignment?.withdraw();
      viewPhase = 'detached';
      deferredFocusObservers.length = 0;
      const effects: Effect[] = [...disposers];
      disposers.length = 0;
      for (const task of tasks.values()) effects.push(() => task.dispose());
      for (const projection of projections) projection.disconnect(effects);
      observeDelivery(deliver(effects));
    });
  }
  function isHostedNativeControl(node: unknown) {
    const type = (node as { type?: { kind?: unknown } } | null | undefined)?.type;
    return type?.kind === 'native-control';
  }
  function renderWith(render: ReturnType<Declaration['setup']>) {
    return <P extends PropsBaseType>(renderer: RendererHandle<P>) => {
      geometry.beginRender();
      let rendering = true;
      const reads = new Set<object>();
      try {
        const result = render({
          get: readView(undefined, () => rendering && alive, { track: reads }).get,
          nativeControl() {
            if (arguments.length > 0) {
              return renderer.nativeControl(...(Array.from(arguments) as []));
            }
            if (!nativeControlKind)
              throw new Error(
                '[Authoring] renderer.nativeControl() requires a def.native declaration'
              );
            if (nativeControlHosted) return renderer.nativeControl();
            const tag =
              nativeControlKind === 'image-view'
                ? 'img'
                : nativeControlKind === 'text-control' && textControlMultiline
                  ? 'textarea'
                  : 'input';
            return renderer.el(tag);
          },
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
        });
        if (result === null) return null;
        if (adapterWindow) {
          const options = adapterWindow;
          if (
            !adapterWindowAxis ||
            [...declaredCaps].some((cap) => cap !== 'scroll' && cap !== 'window') ||
            claimedRoles.size ||
            nativeControlKind ||
            !('type' in result) ||
            result.type !== 'div' ||
            result.style !== undefined ||
            result.disabled !== undefined ||
            result.tabIndex !== undefined ||
            (result.children != null &&
              (!Array.isArray(result.children) || result.children.length > 0))
          )
            throw new Error(
              '[WC Adapter] window requires a standalone fixed scroll root with an empty authored template'
            );
          const generation = viewGeneration;
          const current = () => alive && viewPhase === 'mounted' && generation === viewGeneration;
          const read = readView(undefined, () => rendering && alive, { track: reads });
          return markAdapterWindowLeaf(renderer.el('div'), {
            owner: options,
            generation,
            axis: adapterWindowAxis,
            current,
            inputs: {
              keys: read.get(options.keys),
              itemExtent: Number(resolveInput(read, options.itemExtent)),
              overscan: Number(resolveInput(read, options.overscan ?? 2)),
              limit: Number(resolveInput(read, options.limit ?? 100)),
            },
            sample(value) {
              const action = options.onSample;
              if (!current() || !action) return;
              fromHost(() => {
                if (current())
                  observeDelivery(
                    dispatch(() =>
                      runSegment<[WindowSample], void>(current, action, [value], generation)
                    )
                  );
              });
            },
          });
        }
        if (
          (nativeControlKind === 'image-view' || nativeControlKind === 'text-control') &&
          nativeControlHosted &&
          isHostedNativeControl(result)
        ) {
          return null;
        }
        // Every Adapter draws one host root and puts the part's rules on it, so a plain root
        // element stands for that host root: drawing it again would keep flex, grid and gap from
        // reaching the children. A root with its own style, disabled or tabIndex is drawn. So is a
        // root around a hosted native control, which an Adapter accepts only as the whole view.
        if (
          typeof result === 'object' &&
          'type' in result &&
          (result.type === 'div' || result.type === 'span') &&
          result.style === undefined &&
          result.disabled === undefined &&
          result.tabIndex === undefined &&
          !isHostedNativeControl(result.children)
        ) {
          return result.children ?? null;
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
  const created = createAuthoringOwner(def, decl.name, bind, host);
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
