/** Complete native TypeScript modules for the checked local component slice. */
import ts from 'typescript';
import {
  AUTHORING_ACCESSIBLE_STATE_SPECS,
  type AuthoringAccessibleStateKey,
} from '@proto.ui/core/internal';
import {
  capabilityOf,
  hasSlot,
  viewNodes,
  lookupDataType,
  type AnatomyFamilyIR,
  type AnatomyRole,
  type CapabilityKind,
  type CapabilityUse,
  type Expr,
  type Binding,
  type ChangeObserver,
  type ComponentBody,
  type ContextKeyIR,
  type PartSubscription,
  type SourceSpan,
  type Stmt,
  type ViewNode,
  type ValueType,
} from '../ir.ts';
import { isNativeControl, portableMaterialSlot } from '../capabilities.ts';
import {
  affectedObservers,
  buttonCommit,
  trivialPureValue,
  type BodyAnalysis,
  type LoweredUnit,
} from '../middle.ts';
import { CAPABILITY_REGISTRY } from '../capabilities.ts';
import type { EsmExternBindings } from '../targets/extern-bindings.ts';
import { bindTaskExterns, moduleExports } from './typescript-extern.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { ImportBag, NameAllocator, IDENT_RE } from './names.ts';
import type { ReservedHostProp } from '../target-description.ts';

const capInputFn = (cap: CapabilityUse | undefined, name: string): string | undefined =>
  cap?.inputs.find((i) => i.name === name)?.fn;

/** Shared TypeScript support types. A caller renderer has a host-specific signature instead. */
const TRAIT_PROP_TYPES = {
  instanceAssociations: ['control-label', 'InstanceAssociations'],
  puiTriggerParent: ['traits', 'TriggerRoute'],
  preferenceSource: ['preferences', 'WebPreferenceSource'],
  materialProvider: ['material', 'MaterialHostProvider'],
} as const satisfies Record<Exclude<ReservedHostProp, 'renderItem'>, readonly [string, string]>;
type TraitProp = keyof typeof TRAIT_PROP_TYPES;

/** Root accessibility attributes derived from the shared typed accessible state contract. */
type RootA11yFact = {
  name: string;
  text?: string;
  fn?: string;
  mode?: 'text' | 'nonempty-text' | 'bool' | 'finite-number' | 'table-count' | 'positive-int';
};

function rootA11yFacts(
  acc: CapabilityUse<'accessible'> | undefined,
  behaviors: readonly { binding: { id: string; type: ValueType } }[]
): RootA11yFact[] {
  if (!acc) return [];
  const out: RootA11yFact[] = [];
  if (acc.meta?.role !== undefined) {
    out.push({ name: 'role', text: acc.meta.role });
  } else {
    const roleFn = capInputFn(acc, 'role');
    if (roleFn) out.push({ name: 'role', fn: roleFn, mode: 'nonempty-text' });
  }
  const nameFn = capInputFn(acc, 'name');
  if (nameFn) out.push({ name: 'aria-label', fn: nameFn, mode: 'text' });
  for (const [key, spec] of Object.entries(AUTHORING_ACCESSIBLE_STATE_SPECS) as [
    AuthoringAccessibleStateKey,
    (typeof AUTHORING_ACCESSIBLE_STATE_SPECS)[AuthoringAccessibleStateKey],
  ][]) {
    const fn = capInputFn(acc, key);
    if (!fn) continue;
    if (spec.kind === 'boolean') {
      out.push({ name: spec.aria, fn, mode: 'bool' });
    } else if (spec.kind === 'bool-or-enum') {
      const fnType = behaviors.find((behavior) => behavior.binding.id === fn)?.binding.type;
      out.push({ name: spec.aria, fn, mode: fnType === 'bool' ? 'bool' : 'text' });
    } else if (spec.kind === 'enum') {
      out.push({
        name: spec.aria,
        fn,
        mode: spec.aria === 'aria-orientation' ? 'nonempty-text' : 'text',
      });
    } else if (spec.kind === 'text') {
      out.push({ name: spec.aria, fn, mode: 'nonempty-text' });
    } else if (spec.kind === 'finite-number') {
      out.push({ name: spec.aria, fn, mode: 'finite-number' });
    } else if (spec.kind === 'table-count') {
      out.push({ name: spec.aria, fn, mode: 'table-count' });
    } else {
      out.push({ name: spec.aria, fn, mode: 'positive-int' });
    }
  }
  if (acc.callback) out.push({ name: 'data-pui-a11y-actions', text: 'activate' });
  return out;
}
import {
  lowerObserverDiff,
  lowerTsStatements,
  type TsTaskNodes,
  type TsCommit,
  type TsDelivery,
  tsTaskCall,
  tsVariable as variable,
  tsParam as param,
  tsBlock as block,
} from './typescript-flow.ts';
import {
  call,
  factory as f,
  identifier as id,
  lowerExpression,
  hasTsOperation,
  member,
  property,
  propertyName,
  readonlyArray,
  readonlyField,
  sourceFile,
  literalNode,
  plainNode,
  textType,
  withOrigin,
  withOriginAll,
} from './typescript-ast.ts';
import {
  allocDataUsage,
  tsTypeNode,
  lowerEquality,
  lowerCheckedEquality,
  moduleValueReader,
  lowerDataDeclarations,
  type DataContext,
} from './typescript-data.ts';
import {
  SCALAR_READ,
  constraintLiteral,
  controlledInputs,
  fixedInputCheck,
  controlledValue,
  inputCell,
  inputSelector,
  inputShape,
  lowerInputRead,
  domInputGroups,
  lowerDomConnection,
  responseSnapshot,
  projectsInputs,
} from './typescript-input.ts';

const exprStmt = (value: ts.Expression) => f.createExpressionStatement(value);
const arrow = (value: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, value);
const functionArrow = (
  parameters: readonly ts.ParameterDeclaration[],
  value: ts.Expression | ts.Block
) => f.createArrowFunction(undefined, undefined, parameters, undefined, undefined, value);

/** Bind a storage place once; the language backend owns the initializer and action. */
export interface LocalStorage {
  live: ts.Expression;
  rendered: ts.Expression;
  /** The accepted value before the host selected the current inputs. */
  previous?: ts.Expression;
  initialize(value: ts.Expression): readonly ts.Statement[];
  write(value: ts.Expression): readonly ts.Statement[];
}
export interface LocalHostContext {
  names: NameAllocator;
  imports: ImportBag;
  localName: string;
  authoredName: string;
  propsName: string;
  props: string;
  hasChildren: boolean;
  hasEvents: boolean;
  hasOwner: boolean;
  projectsInputs: boolean;
  trustedHostTypes: boolean;
}
/** Public input declaration already resolved by the language compiler. */
export interface NativeInput {
  name: string;
  domain?: ReturnType<typeof inputShape>['domain'];
  type: ts.TypeNode;
  optional: boolean;
  fallback?: boolean;
  defaultValue?: ts.Expression;
  defaultFactory?: boolean;
}
export interface NativeSignal {
  name: string;
  model: string | undefined;
  type: ts.TypeNode;
  unit: boolean;
}
export interface NativeContextRead {
  initialize: ts.Expression;
  /** Host subscription for display and mount. Logical reads use the accepted source. */
  rendered?(source: ts.Expression): ts.Expression;
  value(source: ts.Expression): ts.Expression;
}
export interface NativeContextProvider {
  setup: readonly ts.Statement[];
  wrap(view: ts.Expression): ts.Expression;
}
/** What a provided value reads, for a host that notifies its subscribers itself. */
export interface ContextPublication {
  /** Declaration order among the component's providers. */
  index: number;
  /** Input names the provided value reads. */
  inputs: readonly string[];
  /** Consumed contexts, by declaration order, the provided value reads. */
  contexts: readonly number[];
}
export interface NativeAnatomyHost {
  family(table: string, channel: string): ts.Expression;
  bind(channel: ts.Expression, participant: ts.Expression, hint: string): readonly ts.Statement[];
  provide(channel: ts.Expression, domain: ts.Expression, view: ts.Expression): ts.Expression;
}
export interface NativeLifecycle {
  /** `cleanup`: detaching the view runs authored cleanup actions. */
  /** `deferDetach`: keep view bindings across synchronous DOM moves until retirement. */
  bind:
    | { name: string; initializer: ts.Expression; cleanup: boolean; deferDetach?: boolean }
    | undefined;
  created: readonly ts.Statement[];
  retire: readonly ts.Statement[];
}
/** Host portal layer for a root overlay whose logical view moves between trees. */
export interface NativePortalView {
  readonly setup: readonly ts.Statement[];
  /** Owner anchor for hosts whose portal target is not created by `target()`. */
  owner?(overlay: ts.Expression): ts.Expression;
  /** Optional statements executed inside view-attach before `overlay.attach(...)`. */
  beforeAttach?(
    root: ts.Expression,
    owner: ts.Expression,
    signal: ts.Expression
  ): readonly ts.Statement[];
  wrap(
    view: ts.Expression,
    overlay: ts.Expression,
    track?: readonly ts.Expression[]
  ): ts.Expression;
}
/** Host render-commit phases that publish inputs before layout and commit after it. */
export interface NativeViewCommit {
  /** Trigger a render after a view-lifetime capability settles. */
  refresh?(): { setup: readonly ts.Statement[]; trigger: ts.Expression };
  commit(
    publish: readonly ts.Statement[],
    layout: readonly ts.Statement[],
    revision?: { readonly name: string; render(): ts.Expression },
    livePublish?: readonly ts.Statement[]
  ): readonly ts.Statement[];
}
export interface LocalHost {
  input(spec: NativeInput): ts.Expression;
  /** Input callback (React) or instance-bound event delivery (Vue). */
  signal(
    spec: NativeSignal,
    component: string
  ): ts.Expression | ((args: readonly ts.Expression[]) => ts.Expression) | undefined;
  contextKey(
    key: ContextKeyIR,
    type: ts.TypeNode,
    check: ts.Expression,
    same: ts.Expression
  ): ts.Expression;
  contextRead(
    key: ts.Expression,
    type: ts.TypeNode,
    debugName: string,
    origin: string,
    optional?: boolean
  ): NativeContextRead;
  contextProvide(
    key: ts.Expression,
    rendered: ts.Expression,
    read: ts.Expression,
    publication: ContextPublication
  ): NativeContextProvider;
  /** Read accepted inputs for a provided Context getter, even during descendant teardown. */
  contextInputs?(): ts.Expression;
  inputAbsence: 'own-property' | 'defined-value';
  /** Frameworks whose setup scope survives renders recompute view geometry per update hook. */
  dynamicGeometryRevision?: boolean;
  /** Reactive hosts whose `sync` tracks property reads inside `owner.read()`. */
  reactiveInputSync?: boolean;
  hasOwnInput?: (name: string) => ts.Expression;
  hasFallbackInput?: (name: string) => ts.Expression;
  storage(
    name: string,
    type: ts.TypeNode,
    writable: boolean,
    hint: string,
    select?: { inputs: ts.Expression; value: ts.Expression; previous: boolean }
  ): LocalStorage;
  /** Notify the subscribers of a provider, by `ContextPublication.index`, after a commit
   * changed what it reads. A host without it notifies on its own. */
  publishProvider?(index: number): ts.Statement;
  slot(attributes?: readonly [string, ts.Expression][]): ts.Expression;
  /** Window root materializer input; React exposes a keyed renderer prop. */
  windowRenderItem?(): ts.Expression;
  /** Invoke the window item renderer for a row key (defaults to `renderer?.(key)`). */
  windowItem?(renderer: ts.Expression, key: ts.Expression): ts.Expression;
  /** Imperative DOM window track for hosts that manage rows without VNodes. */
  windowTrack?(window: ts.Expression, renderer: ts.Expression): ts.Expression;
  keyedChild?(
    component: ts.Expression,
    key: string | ts.Expression,
    props?: readonly [string, ts.Expression][]
  ): ts.Expression;
  child?(
    component: ts.Expression,
    key: ts.Expression,
    props: readonly [string, ts.Expression][]
  ): ts.Expression;
  anatomy?: NativeAnatomyHost;
  element(
    tag: string,
    svg: boolean,
    attributes: readonly [string, ts.Expression][],
    children: readonly ts.Expression[]
  ): ts.Expression;
  /** React resets an unmanaged textarea's defaultValue on every commit; pass the current input. */
  textareaDefaultValue?: boolean;
  flattenSlots?: boolean;
  /** Root ref for a view epoch with unmount cleanup, when the host's ref can detach and
   * reattach within one instance (React StrictMode, Activity). Such an epoch comes from
   * `bindReattachableViewEpoch`; instance end calls the epoch itself. */
  reattachableRoot?(epoch: ts.Identifier): ts.Expression;
  inactive?: ts.Expression;
  /** Native invalidation after the already planned commit, when storage is not reactive. */
  notify?: () => ts.Statement;
  /** Owner lease for public projections and dispatch. */
  publicOwner: {
    expression: ts.Identifier;
    admit(read: ts.Expression, check?: ts.Expression, fallback?: boolean): ts.Expression;
    initialize(inputs: ts.Expression, reader: ts.Expression): readonly ts.Statement[];
    observe?(read: ts.Expression, accept: ts.Expression): readonly ts.Statement[];
    /** A host without a selecting cell runs `publish` after each write of the named input. */
    publishInput?(name: string, publish: ts.Expression): void;
    /** Compare each committed input record with its predecessor. */
    published?(
      inputs: ts.Expression,
      accept: ts.Expression,
      dependencies: readonly ts.Expression[]
    ): ts.Statement;
  };
  stable(name: string, initializer: ts.Expression): ts.Statement;
  /** Schedule scroll geometry input publication before paint and its committed revision after layout. */
  geometryEffects?(spec: {
    beforePaint: readonly ts.Statement[];
    afterLayout: readonly ts.Statement[];
  }): readonly ts.Statement[];
  portal?(): NativePortalView;
  viewCommit?: NativeViewCommit;
  /** Run `effect` before the first view binding and again after a dependency changes. */
  sync(
    dependencies: readonly ts.Expression[],
    effect: ts.Expression,
    onRender?: boolean
  ): readonly ts.Statement[];
  /** Publish view inputs and commit a host view revision after layout updates. */
  commitView?(spec: {
    renderRevision: () => ts.Expression;
    renderPublish: () => ts.Statement;
    livePublish: () => ts.Expression;
    commit: (revision: ts.Expression) => ts.Statement;
  }): {
    readonly setup: readonly ts.Statement[];
    readonly attachCommit?: (revision: ts.Expression) => ts.Statement;
  };
  appearance(type: ts.TypeNode, origin: string): ts.Expression;
  declarations?: () => readonly ts.Statement[];
  /** Scope per-render input reads around the view. Defaults to an immediately invoked closure. */
  render?(setup: readonly ts.Statement[], view: ts.Expression): ts.Expression;
  /** Assemble only the native lifecycle/module shell around already compiled nodes. */
  module(
    body: readonly ts.Statement[],
    view: ts.Expression,
    rootSlot: boolean,
    handle?: LocalPublicHandle,
    lifecycle?: NativeLifecycle
  ): readonly ts.Statement[];
}
export type LocalHostBinding = (context: LocalHostContext) => LocalHost;

export interface LocalPublicHandle {
  owner: ts.Expression;
  typeName: string;
  properties: readonly ts.ObjectLiteralElementLike[];
}

function hasElementActivate(ir: ComponentBody): boolean {
  for (const node of viewNodes(ir.view)) if (node.kind === 'element' && node.activate) return true;
  return false;
}

/** The checked execution plan owns staging and failure. A stateful public
 * module needs one physical element for its view lifetime. Geometry and
 * material capabilities also require that public owner. Context and slots
 * do not determine whether its actions can execute transactionally. */
function ownsInstance(ir: ComponentBody, elementActivate = false): boolean {
  return Boolean(
    // Geometry measures the element and material owns a published surface;
    // other capabilities only decorate the view.
    ir.capabilities.some(
      (cap) =>
        cap.kind === 'overlay' ||
        cap.kind === 'preferences' ||
        cap.kind === 'focus' ||
        cap.kind === 'geometry' ||
        cap.kind === 'hitParticipation' ||
        cap.kind === 'positioning' ||
        cap.kind === 'focusScope' ||
        cap.kind === 'focusEntry' ||
        cap.kind === 'axis' ||
        cap.kind === 'presence' ||
        cap.kind === 'material' ||
        cap.kind === 'trigger' ||
        cap.kind === 'scroll' ||
        cap.kind === 'window' ||
        ((cap.kind === 'accessible' || cap.kind === 'control-label') && Boolean(cap.callback)) ||
        isNativeControl(cap)
    ) ||
    ir.connections?.length ||
    ir.observers?.length ||
    ir.controlled?.length ||
    ir.props.some(
      (input) => input.controlMode === 'fixed-instance' || input.empty === 'fallback'
    ) ||
    ir.actions.length ||
    ir.projections.length ||
    ir.created.length ||
    ir.unmounted?.length ||
    ir.tasks.length ||
    (elementActivate && hasElementActivate(ir)) ||
    ir.capabilities.some((cap) => cap.kind === 'anatomy')
  );
}

/** A root that publishes focus state, without disabled eligibility, an exposed
 * command or composed children. The host description must realize the focus trait. */
function supportsNativeFocus(
  unit: LoweredUnit,
  body: ComponentBody,
  composedChild = false
): boolean {
  if (unit.description.realizations.focus.role === 'unsupported') return false;
  if ((unit.ir.components.length && !composedChild) || body.view.kind !== 'element') return false;
  if (body.capabilities.filter((cap) => cap.kind === 'focus').length !== 1) return false;
  if (
    body.capabilities.some(
      (cap) =>
        cap.kind !== 'focus' &&
        cap.kind !== 'preferences' &&
        cap.kind !== 'accessible' &&
        cap.kind !== 'control-label' &&
        cap.kind !== 'style-rule' &&
        cap.kind !== 'text-control' &&
        cap.kind !== 'trigger' &&
        cap.kind !== 'anatomy' &&
        cap.kind !== 'hitParticipation' &&
        cap.kind !== 'material' &&
        cap.kind !== 'material-rule' &&
        cap.kind !== 'focusRoving' &&
        cap.kind !== 'focusEntry' &&
        cap.kind !== 'presence' &&
        cap.kind !== 'axis'
    )
  )
    return false;
  const focus = capabilityOf(body.capabilities, 'focus');
  if (!focus) return false;
  if (focus.callback || focus.mode || focus.policies) return false;
  if (focus.inputs.some((input) => !['disabled', 'selected', 'active'].includes(input.name)))
    return false;
  if (composedChild && !focus.inputs.some((input) => input.name === 'disabled')) return false;
  if (!focus.meta?.publish) return false;
  return ownsInstance(body);
}

/** A root trigger whose press routing uses the shared TriggerRoute surface. */
function supportsNativeTrigger(unit: LoweredUnit, body: ComponentBody): boolean {
  if (unit.ir.components.length && !unit.ir.components.some((child) => child.id === body.id))
    return false;
  const triggers = body.capabilities.filter((cap) => cap.kind === 'trigger');
  if (triggers.length !== 1) return false;
  const trigger = triggers[0]!;
  if (trigger.inputs.length || trigger.mode || trigger.policies || trigger.callback || trigger.meta)
    return false;
  if (body.view.kind !== 'element' || body.view.activate) return false;
  return true;
}

const ANATOMY_OPS = new Set([
  'anatomy.partsOf',
  'anatomy.indexOfSelf',
  'anatomy.idOfSelf',
  'anatomy.length',
  'anatomy.at',
  'anatomy.partId',
  'anatomy.get',
  'anatomy.where',
  'anatomy.indexOfState',
  'anatomy.indexOfId',
  'anatomy.step',
  'anatomy.matchPrefix',
  'anatomy.tableCell',
  'anatomy.call',
  'anatomy.focusSelf',
]);

const FOCUS_ROVING_OPS = new Set([
  'focusRoving.focusFirst',
  'focusRoving.focusLast',
  'focusRoving.focusNext',
  'focusRoving.focusPrev',
  'focusRoving.focusSelected',
  'focusRoving.configure',
]);

function isSupportedOperation(op: string, anatomy: boolean): boolean {
  return (
    hasTsOperation(op) ||
    FOCUS_ROVING_OPS.has(op) ||
    (anatomy && (ANATOMY_OPS.has(op) || op.startsWith('anatomy:')))
  );
}

function supportsAnatomyCapabilities(unit: LoweredUnit, body: ComponentBody): boolean {
  const anatomyCaps = body.capabilities.filter((cap) => cap.kind === 'anatomy');
  if (!anatomyCaps.length) return true;
  if (
    body.capabilities.some(
      (cap) =>
        cap.kind !== 'anatomy' &&
        cap.kind !== 'focus' &&
        cap.kind !== 'accessible' &&
        cap.kind !== 'hitParticipation' &&
        cap.kind !== 'style-rule' &&
        cap.kind !== 'overlay' &&
        cap.kind !== 'control-label' &&
        cap.kind !== 'focusRoving' &&
        cap.kind !== 'focusEntry' &&
        cap.kind !== 'presence' &&
        cap.kind !== 'axis' &&
        cap.kind !== 'preferences' &&
        cap.kind !== 'material' &&
        cap.kind !== 'material-rule' &&
        !(cap.kind === 'trigger' && supportsNativeTrigger(unit, body))
    )
  )
    return false;
  const families = new Map((unit.ir.families ?? []).map((fam) => [fam.id, fam]));
  return anatomyCaps.every((cap) => {
    if (
      cap.kind !== 'anatomy' ||
      cap.inputs.length ||
      cap.callback ||
      cap.mode ||
      cap.policies ||
      !cap.meta?.role
    )
      return false;
    const role = families
      .get(cap.meta.family)
      ?.roles.find((entry) => entry.name === cap.meta!.role);
    return Boolean(role);
  });
}

function supportsNativeHitParticipation(
  unit: LoweredUnit,
  body: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('hitParticipation')) return false;
  const binding = info.realizations.get('hitParticipation');
  if (!binding) return false;
  if (
    (unit.ir.components.length &&
      !(body.id === unit.ir.id || unit.ir.components.some((child) => child.id === body.id))) ||
    body.view.kind !== 'element' ||
    body.view.tag === 'native-control'
  )
    return false;
  const caps = body.capabilities.filter((cap) => cap.kind === 'hitParticipation');
  if (caps.length !== 1) return false;
  const hit = caps[0]!;
  if (hit.callback || hit.mode || hit.policies || hit.meta) return false;
  if (binding.roots && !binding.roots.includes('element')) return false;
  return hit.inputs.length === 1 && hit.inputs[0]?.name === 'mode';
}

/** A root material slot with optional material-rule candidates and optional onSample
 * callback, without sibling capabilities or composed children. Admission reads the
 * selected target description rather than branching on a target name. */
function supportsNativeMaterial(
  unit: LoweredUnit,
  body: ComponentBody,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (
    (unit.ir.components.length &&
      (!unit.ir.components.some((child) => child.id === body.id) ||
        !capabilities.has('material'))) ||
    body.view.kind !== 'element'
  )
    return false;
  if (body.view.tag === 'native-control') return false;
  const material = capabilityOf(body.capabilities, 'material');
  if (!material || material.inputs.length || material.mode || material.policies) return false;
  if (material.callback) {
    const callback = body.behaviors.find((fn) => fn.binding.id === material.callback);
    if (!callback || callback.phase !== 'action' || callback.params.length > 1) return false;
  }
  const realization = unit.description.realizations.material;
  if (
    realization.role === 'unsupported' ||
    !realization.reservedProps?.includes('preferenceSource') ||
    !realization.reservedProps?.includes('materialProvider')
  )
    return false;
  for (const cap of body.capabilities) {
    if (cap === material) continue;
    if (
      cap.kind === 'preferences' ||
      cap.kind === 'style-rule' ||
      cap.kind === 'accessible' ||
      cap.kind === 'control-label' ||
      cap.kind === 'focus' ||
      cap.kind === 'focusRoving' ||
      cap.kind === 'focusEntry' ||
      cap.kind === 'presence' ||
      cap.kind === 'axis' ||
      cap.kind === 'anatomy' ||
      cap.kind === 'trigger'
    )
      continue;
    if (cap.kind !== 'material-rule') return false;
    if (unit.description.realizations['material-rule'].role === 'unsupported') return false;
    if (cap.callback || cap.mode || cap.policies) return false;
    if (!cap.meta?.candidate || !capInputFn(cap, 'when')) return false;
  }
  return true;
}

function staticChildKey(key: ReturnType<typeof trivialPureValue>): string | undefined {
  return key?.kind === 'lit' && key.value.kind === 'text' ? key.value.value : undefined;
}

/** Whether the given component body (root by default) lowers with a public owner. */
export const ownsPublicInstance = (
  { ir, bodies }: LoweredUnit,
  body: ComponentBody = ir
): boolean => !bodies.get(body.id)!.localOnly && ownsInstance(body);

export interface LocalAdmissionOptions {
  keyedChildren?: boolean;
  dynamicChildKeys?: boolean;
  localOnlyContextKeys?: boolean;
  capabilities?: readonly CapabilityKind[];
  elementActivate?: boolean;
  sharedControlledLocals?: boolean;
  anatomy?: boolean;
  slotRoot?: boolean;
}

/**
 * Bounded native capability admission driven by the selected target description and middle-end
 * analysis: admits activation-bearing `accessible` roots and callback-bearing `control-label`
 * targets (individually or paired) on an uncomposed HTML element root, leaving callback-free
 * roots, sibling capabilities, and composed modules on their existing paths.
 */
function supportsNativeAccessibility(
  unit: LoweredUnit,
  ir: ComponentBody,
  info: BodyAnalysis,
  admitted: ReadonlySet<CapabilityKind>
): boolean {
  const accessibility = ir.capabilities.filter(
    (cap) => cap.kind === 'accessible' || cap.kind === 'control-label'
  );
  if (!accessibility.length) return true;
  if (
    (unit.ir.components.length && !unit.ir.components.some((child) => child.id === ir.id)) ||
    ir.view.kind !== 'element' ||
    ir.view.tag === 'native-control'
  )
    return false;
  if (!accessibility.some((cap) => Boolean(cap.callback))) return false;
  for (const cap of accessibility) {
    if (!admitted.has(cap.kind)) return false;
    const realization = unit.description.realizations[cap.kind];
    if (realization.role === 'unsupported' || !info.realizations.has(cap.kind)) return false;
    if (realization.roots && !realization.roots.includes(ir.view.kind)) return false;
    if (realization.inputs && cap.inputs.some((input) => !realization.inputs!.includes(input.name)))
      return false;
    if (cap.meta) {
      for (const [key, value] of Object.entries(cap.meta)) {
        if (value === undefined) continue;
        if (realization.metadata && !realization.metadata.includes(key)) return false;
        const allowed = realization.metadataValues?.[key];
        if (allowed && !allowed.some((candidate) => candidate === value)) return false;
      }
    }
    if (cap.callback) {
      if (realization.callback === 'none') return false;
      const callback = ir.behaviors.find((fn) => fn.binding.id === cap.callback);
      if (
        !callback ||
        callback.phase !== 'action' ||
        callback.params.length !== 0 ||
        callback.binding.type !== 'unit'
      )
        return false;
    }
    if (cap.kind === 'control-label') {
      if (!cap.callback || cap.meta?.kind === 'label') return false;
      if (
        !realization.reservedProps?.includes('instanceAssociations') ||
        !info.reservedProps.includes('instanceAssociations')
      )
        return false;
    }
  }
  return true;
}

function supportsNativeGeometry(
  unit: LoweredUnit,
  ir: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('geometry')) return false;
  if (!info.realizations.has('geometry')) return false;
  if (unit.description.realizations.geometry.role === 'unsupported') return false;
  if (
    (ir.capabilities.length !== 1 &&
      !(
        ir.capabilities.length === 2 &&
        ir.capabilities.some((cap) => cap.kind === 'geometry') &&
        ir.capabilities.some((cap) => cap.kind === 'presence')
      )) ||
    ir.view.kind !== 'element' ||
    ir.view.tag === 'native-control'
  )
    return false;
  const geometry = capabilityOf(ir.capabilities, 'geometry');
  if (!geometry) return false;
  if (!geometry.callback) return true;
  const callback = ir.behaviors.find((fn) => fn.binding.id === geometry.callback);
  return callback !== undefined && callback.params.length <= 1;
}

function supportsNativeFocusRoving(
  unit: LoweredUnit,
  body: ComponentBody,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('focusRoving')) return false;
  const realization = unit.description.realizations.focusRoving;
  if (realization.role === 'unsupported' || body.view.kind !== 'element') return false;
  const roving = capabilityOf(body.capabilities, 'focusRoving');
  return Boolean(
    roving &&
    roving.inputs.every((input) => realization.inputs?.includes(input.name) ?? true) &&
    Object.keys(roving.policies ?? {}).every(
      (key) => realization.policies?.[key]?.includes(roving.policies![key]!) ?? true
    )
  );
}

function supportsNativeFocusEntry(
  unit: LoweredUnit,
  body: ComponentBody,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('focusEntry')) return false;
  const realization = unit.description.realizations.focusEntry;
  if (realization.role === 'unsupported' || body.view.kind !== 'element') return false;
  const entry = capabilityOf(body.capabilities, 'focusEntry');
  return Boolean(
    entry &&
    entry.inputs.every((input) => realization.inputs?.includes(input.name) ?? true) &&
    Object.keys(entry.policies ?? {}).every(
      (key) => realization.policies?.[key]?.includes(entry.policies![key]!) ?? true
    )
  );
}

/** Bounded single-root positioning or focusScope capability publishing view inputs. */
function supportsNativeViewInputs(
  unit: LoweredUnit,
  ir: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>,
  kind: 'positioning' | 'focusScope'
): boolean {
  if (!capabilities.has(kind)) return false;
  if (unit.ir.components.length || !info.realizations.has(kind)) return false;
  if (unit.description.realizations[kind].role === 'unsupported') return false;
  if (
    ir.capabilities.length !== 1 ||
    ir.view.kind !== 'element' ||
    ir.view.tag === 'native-control'
  )
    return false;
  const use = capabilityOf(ir.capabilities, kind);
  if (!use || use.callback || use.meta !== undefined) return false;
  if (use.policies && Object.keys(use.policies).length) return false;
  const binding = info.realizations.get(kind);
  if (!binding) return false;
  if (binding.roots && !binding.roots.includes('element')) return false;
  if (binding.inputs && use.inputs.some((input) => !binding.inputs!.includes(input.name)))
    return false;
  const spec = CAPABILITY_REGISTRY[kind];
  const seen = new Set<string>();
  for (const input of use.inputs) {
    if (!Object.hasOwn(spec.inputs, input.name) || seen.has(input.name)) return false;
    seen.add(input.name);
  }
  return true;
}

function supportsNativePresence(
  ir: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('presence')) return false;
  if (!info.realizations.has('presence')) return false;
  if (ir.view.kind !== 'element' || ir.view.tag === 'native-control') return false;
  const presence = capabilityOf(ir.capabilities, 'presence');
  if (!presence) return false;
  const realization = info.realizations.get('presence');
  if (!realization) return false;
  if (realization.roots && !realization.roots.includes('element')) return false;
  if (
    realization.inputs &&
    presence.inputs.some((input) => !realization.inputs!.includes(input.name))
  )
    return false;
  if (presence.mode && realization.modes && !realization.modes.includes(presence.mode))
    return false;
  if (presence.callback) {
    if (realization.callback === 'none') return false;
    const callback = ir.behaviors.find((fn) => fn.binding.id === presence.callback);
    if (!callback || callback.params.length > 1) return false;
  }
  return true;
}

/** A root axis gesture surface sharing the target view geometry for measurement. */
function supportsNativeAxis(
  unit: LoweredUnit,
  ir: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('axis')) return false;
  if (unit.ir.components.length && !unit.ir.components.some((child) => child.id === ir.id))
    return false;
  if (!info.realizations.has('axis')) return false;
  const realization = unit.description.realizations.axis;
  if (realization.role === 'unsupported') return false;
  if (ir.view.kind !== 'element' || ir.view.tag === 'native-control') return false;
  const axis = capabilityOf(ir.capabilities, 'axis');
  if (!axis) return false;
  const binding = info.realizations.get('axis');
  if (!binding) return false;
  if (binding.roots && !binding.roots.includes('element')) return false;
  if (binding.inputs && axis.inputs.some((input) => !binding.inputs!.includes(input.name)))
    return false;
  const spec = CAPABILITY_REGISTRY.axis;
  if (axis.mode !== undefined && !spec.modes?.includes(axis.mode)) return false;
  if (binding.modes && axis.mode !== undefined && !binding.modes.includes(axis.mode)) return false;
  if (
    axis.policies &&
    Object.entries(axis.policies).some(
      ([key, value]) => !(spec.policies?.[key]?.includes(value) ?? false)
    )
  )
    return false;
  const seen = new Set<string>();
  for (const input of axis.inputs) {
    if (!Object.hasOwn(spec.inputs, input.name) || seen.has(input.name)) return false;
    seen.add(input.name);
  }
  if (axis.callback) {
    if (realization.callback === 'none') return false;
    const callback = ir.behaviors.find((fn) => fn.binding.id === axis.callback);
    if (!callback || callback.phase !== 'action' || callback.params.length > 1) return false;
  }
  return true;
}

const SCROLL_SAMPLE_FIELDS = [
  ['generation', 'number'],
  ['revision', 'number'],
  ['position', 'number'],
  ['viewportRatio', 'number'],
  ['atStart', 'bool'],
  ['atEnd', 'bool'],
] as const;

/** The callback receives one complete ScrollSample, never a partial record the host cannot supply. */
function isScrollSampleType(types: LoweredUnit['ir']['types'], type: ValueType): boolean {
  const data = lookupDataType(types, type);
  if (data?.kind !== 'record' || data.fields.length !== SCROLL_SAMPLE_FIELDS.length) return false;
  return SCROLL_SAMPLE_FIELDS.every(([name, kind]) =>
    data.fields.some((field) => field.name === name && field.type === kind)
  );
}

/** Admit the bounded native root scroll realization supplied by the selected target. */
function supportsNativeScroll(
  unit: LoweredUnit,
  ir: ComponentBody,
  info: BodyAnalysis,
  admitted: ReadonlySet<CapabilityKind>
): boolean {
  if (!admitted.has('scroll')) return false;
  if (
    ir.capabilities.length !== 1 &&
    !(
      ir.capabilities.length === 2 &&
      ir.capabilities.some((cap) => cap.kind === 'scroll') &&
      ir.capabilities.some((cap) => cap.kind === 'window')
    )
  )
    return false;
  if (ir.view.kind !== 'element' || ir.view.tag === 'native-control') return false;
  const scroll = capabilityOf(ir.capabilities, 'scroll');
  if (!scroll) return false;
  const realization = unit.description.realizations.scroll;
  if (realization.role === 'unsupported' || info.realizations.get('scroll') !== realization)
    return false;
  if (realization.roots && !realization.roots.includes('element')) return false;
  const spec = CAPABILITY_REGISTRY.scroll;
  if (scroll.mode !== undefined && !spec.modes?.includes(scroll.mode)) return false;
  if (realization.modes && scroll.mode !== undefined && !realization.modes.includes(scroll.mode))
    return false;
  if (scroll.policies && Object.keys(scroll.policies).length) return false;
  const meta: unknown = scroll.meta;
  if (meta !== undefined) return false;
  const seen = new Set<string>();
  for (const input of scroll.inputs) {
    if (!Object.hasOwn(spec.inputs, input.name) || seen.has(input.name)) return false;
    seen.add(input.name);
  }
  if (
    realization.inputs &&
    scroll.inputs.some((input) => !realization.inputs!.includes(input.name))
  )
    return false;
  if (scroll.callback) {
    if (realization.callback === 'none' || realization.callback === 'nullary') return false;
    const callback = ir.behaviors.find((fn) => fn.binding.id === scroll.callback);
    if (
      !callback ||
      callback.phase !== 'action' ||
      callback.params.length > 1 ||
      callback.binding.type !== 'unit' ||
      (callback.params.length === 1 && !isScrollSampleType(unit.ir.types, callback.params[0]!.type))
    )
      return false;
  }
  return true;
}

function supportsNativeWindow(
  unit: LoweredUnit,
  body: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('window')) return false;
  if (!info.realizations.has('window')) return false;
  if (unit.description.realizations.window.role === 'unsupported') return false;
  if (
    (unit.ir.components.length && !unit.ir.components.some((child) => child.id === body.id)) ||
    body.view.kind !== 'element' ||
    body.view.tag === 'native-control'
  )
    return false;
  const kinds = body.capabilities.map((cap) => cap.kind);
  if (!kinds.includes('scroll') || kinds.some((kind) => kind !== 'scroll' && kind !== 'window'))
    return false;
  const win = capabilityOf(body.capabilities, 'window');
  if (!win) return false;
  if (win.mode !== undefined || win.policies || win.meta !== undefined) return false;
  if (win.callback) {
    const callback = body.behaviors.find((fn) => fn.binding.id === win.callback);
    if (
      !callback ||
      callback.phase !== 'action' ||
      callback.params.length > 1 ||
      callback.binding.type !== 'unit'
    )
      return false;
  }
  const spec = CAPABILITY_REGISTRY.window;
  const seen = new Set<string>();
  for (const input of win.inputs) {
    if (!Object.hasOwn(spec.inputs, input.name) || seen.has(input.name)) return false;
    seen.add(input.name);
  }
  if (!seen.has('keys') || !seen.has('itemExtent')) return false;
  return true;
}

function supportsNativeOverlay(
  unit: LoweredUnit,
  body: ComponentBody,
  info: BodyAnalysis,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('overlay')) return false;
  const binding = info.realizations.get('overlay');
  if (!binding) return false;
  if (
    (unit.ir.components.length &&
      !(body.id === unit.ir.id || unit.ir.components.some((child) => child.id === body.id))) ||
    body.view.kind !== 'element'
  )
    return false;
  if (
    body.view.tag === 'native-control' ||
    body.capabilities.some((cap) => cap.kind !== 'overlay' && cap.kind !== 'hitParticipation')
  )
    return false;
  const overlay = capabilityOf(body.capabilities, 'overlay');
  if (!overlay) return false;
  if (overlay.callback || overlay.mode || overlay.policies) return false;
  if (overlay.meta && Object.keys(overlay.meta).length) return false;
  if (binding.roots && !binding.roots.includes('element')) return false;
  const inputs = binding.inputs;
  if (inputs && overlay.inputs.some((input) => !inputs.includes(input.name))) return false;
  const names = new Set(overlay.inputs.map((input) => input.name));
  if (!names.has('open')) return false;
  return [...names].every((name) => name === 'open' || name === 'portal' || name === 'container');
}

/**
 * A composited overlay surface combines the portable overlay surface with its
 * optional positioning, focus-scope, boundary and presence companions on one
 * shared geometry. Keep this slice explicit: anything outside these kinds is
 * rejected explicitly rather than inheriting an unbounded combination.
 */
function supportsNativeOverlaySurface(
  unit: LoweredUnit,
  body: ComponentBody,
  info: BodyAnalysis,
  anatomy: boolean,
  capabilities: ReadonlySet<CapabilityKind>
): boolean {
  if (!capabilities.has('overlay')) return false;
  if (
    body.view.kind !== 'element' ||
    body.view.tag === 'native-control' ||
    !(body.id === unit.ir.id || unit.ir.components.some((child) => child.id === body.id))
  )
    return false;
  const allowed = new Set<CapabilityKind>([
    'overlay',
    'presence',
    'positioning',
    'focusScope',
    'boundary',
    'anatomy',
    'hitParticipation',
  ]);
  if (body.capabilities.some((cap) => !allowed.has(cap.kind))) return false;
  const overlays = body.capabilities.filter((cap) => cap.kind === 'overlay');
  if (overlays.length !== 1) return false;
  const overlay = overlays[0]!;
  const overlayBinding = info.realizations.get('overlay');
  if (!overlayBinding) return false;
  if (overlayBinding.roots && !overlayBinding.roots.includes('element')) return false;
  if (
    overlay.callback ||
    overlay.mode ||
    (overlay.policies && Object.keys(overlay.policies).length)
  )
    return false;
  if (overlay.meta && Object.keys(overlay.meta).some((key) => key !== 'regions')) return false;
  const overlayNames = new Set<string>();
  for (const input of overlay.inputs) {
    if (input.name !== 'open' && input.name !== 'portal' && input.name !== 'container')
      return false;
    if (overlayNames.has(input.name)) return false;
    overlayNames.add(input.name);
  }
  if (!overlayNames.has('open')) return false;
  if (
    overlayBinding.inputs &&
    overlay.inputs.some((input) => !overlayBinding.inputs!.includes(input.name))
  )
    return false;
  const regions = overlay.meta?.regions;
  if (regions !== undefined) {
    if (!regions || typeof regions !== 'object' || Array.isArray(regions)) return false;
    const familyId = regions.family;
    if (typeof familyId !== 'string') return false;
    const family = unit.ir.families?.find((candidate) => candidate.id === familyId);
    const trigger = regions.trigger;
    const anchor = regions.anchor;
    if (
      !family ||
      typeof trigger !== 'string' ||
      !family.roles.some((role) => role.name === trigger) ||
      (anchor !== undefined &&
        (typeof anchor !== 'string' || !family.roles.some((role) => role.name === anchor)))
    )
      return false;
    if (!body.capabilities.some((cap) => cap.kind === 'anatomy' && cap.meta?.family === familyId))
      return false;
  }

  const anatomyCaps = body.capabilities.filter((cap) => cap.kind === 'anatomy');
  if (anatomyCaps.length && !anatomy) return false;
  if (
    anatomyCaps.some(
      (cap) =>
        cap.kind !== 'anatomy' ||
        cap.inputs.length ||
        cap.callback ||
        cap.mode ||
        cap.policies ||
        !cap.meta?.role
    )
  )
    return false;
  for (const cap of anatomyCaps) {
    const family = unit.ir.families?.find((candidate) => candidate.id === cap.meta?.family);
    if (!family?.roles.some((role) => role.name === cap.meta?.role)) return false;
  }

  const sliceFor = (
    kind: 'presence' | 'positioning' | 'focusScope' | 'boundary'
  ): CapabilityUse | undefined => {
    const matches = body.capabilities.filter((cap) => cap.kind === kind);
    if (matches.length > 1) return undefined;
    return matches[0];
  };
  const validateBinding = (
    kind: 'presence' | 'positioning' | 'focusScope' | 'boundary',
    use: CapabilityUse
  ): boolean => {
    if (!capabilities.has(kind)) return false;
    const binding = info.realizations.get(kind);
    if (!binding) return false;
    if (binding.roots && !binding.roots.includes('element')) return false;
    if (binding.inputs && use.inputs.some((input) => !binding.inputs!.includes(input.name)))
      return false;
    if (binding.modes && use.mode && !binding.modes.includes(use.mode)) return false;
    if (binding.policies && use.policies) {
      for (const [key, value] of Object.entries(use.policies)) {
        if (!binding.policies[key]?.includes(value)) return false;
      }
    }
    if (binding.metadata && use.meta) {
      if (Object.keys(use.meta).some((key) => !binding.metadata!.includes(key))) return false;
    }
    const spec = CAPABILITY_REGISTRY[kind];
    const seen = new Set<string>();
    for (const input of use.inputs) {
      if (!Object.hasOwn(spec.inputs, input.name) || seen.has(input.name)) return false;
      seen.add(input.name);
    }
    if (use.callback) {
      if (binding.callback === 'none') return false;
      const callback = body.behaviors.find((fn) => fn.binding.id === use.callback);
      if (!callback || callback.params.length > 1) return false;
      if (binding.callback === 'nullary' && callback.params.length !== 0) return false;
    }
    return true;
  };

  const presence = sliceFor('presence');
  if (presence) {
    if (
      !validateBinding('presence', presence) ||
      !presence.inputs.some((input) => input.name === 'present') ||
      (presence.policies && Object.keys(presence.policies).length) ||
      presence.meta !== undefined
    )
      return false;
  }
  const positioning = sliceFor('positioning');
  if (positioning) {
    if (
      !validateBinding('positioning', positioning) ||
      positioning.mode !== undefined ||
      positioning.meta !== undefined
    )
      return false;
  }
  const focusScope = sliceFor('focusScope');
  if (focusScope) {
    if (
      !validateBinding('focusScope', focusScope) ||
      focusScope.callback ||
      focusScope.mode !== undefined ||
      focusScope.meta !== undefined
    )
      return false;
  }
  const boundary = sliceFor('boundary');
  if (boundary) {
    if (
      !validateBinding('boundary', boundary) ||
      !boundary.callback ||
      boundary.mode !== undefined ||
      boundary.meta !== undefined ||
      (boundary.policies && Object.keys(boundary.policies).length)
    )
      return false;
  }
  if (
    body.capabilities.some((cap) => cap.kind === 'hitParticipation') &&
    !supportsNativeHitParticipation(unit, body, info, capabilities)
  )
    return false;
  return true;
}

/** Bounded native admission for standalone native-control roots. */
function supportsNativeCapabilities(
  unit: LoweredUnit,
  ir: ComponentBody,
  info: BodyAnalysis,
  admitted: ReadonlySet<CapabilityKind>,
  composedChild = false
): boolean {
  if (!ir.capabilities.length) return true;
  const controls = ir.capabilities.filter(
    (cap) => cap.kind === 'file-picker' || cap.kind === 'text-control' || cap.kind === 'image-view'
  );
  if (
    (unit.ir.components.length && !composedChild) ||
    controls.length !== 1 ||
    ir.view.kind !== 'element' ||
    ir.view.tag !== 'native-control' ||
    ir.view.children.length ||
    ir.view.activate
  )
    return false;
  const cap = controls[0]!;
  if (!admitted.has(cap.kind)) return false;
  const realization = unit.description.realizations[cap.kind];
  if (realization.role === 'unsupported' || info.realizations.get(cap.kind) !== realization)
    return false;
  if (!realization.tag || !realization.factory) return false;
  if (cap.mode === 'multiline' && !realization.multiline) return false;
  if (cap.kind === 'file-picker' && realization.inputType !== 'file') return false;
  if (realization.roots && !realization.roots.includes('native-control')) return false;
  if (realization.inputs && cap.inputs.some((input) => !realization.inputs!.includes(input.name)))
    return false;
  if (cap.mode && realization.modes && !realization.modes.includes(cap.mode)) return false;
  if (cap.meta) {
    for (const [key, value] of Object.entries(cap.meta)) {
      if (value === undefined) continue;
      if (realization.metadata && !realization.metadata.includes(key)) return false;
      const allowed = realization.metadataValues?.[key];
      if (allowed && !allowed.some((candidate) => candidate === value)) return false;
    }
  }
  if (
    realization.reservedProps?.length &&
    realization.reservedProps.some(
      (prop) => !info.reservedProps.some((reserved) => reserved === prop)
    )
  )
    return false;
  if (cap.callback) {
    if (realization.callback === 'none' || realization.callback === 'nullary') return false;
    const callback = ir.behaviors.find((fn) => fn.binding.id === cap.callback);
    if (
      !callback ||
      callback.phase !== 'action' ||
      callback.params.length !== 1 ||
      callback.binding.type !== 'unit'
    )
      return false;
  }
  return !(
    cap.kind === 'file-picker' &&
    cap.meta?.reset !== undefined &&
    (typeof cap.meta.reset !== 'string' || !cap.meta.reset.trim())
  );
}

function isStandaloneNativeRoot(body: ComponentBody): boolean {
  return (
    body.capabilities.length === 1 &&
    isNativeControl(body.capabilities[0]!) &&
    body.view.kind === 'element' &&
    body.view.tag === 'native-control' &&
    body.view.children.length === 0
  );
}

/** A capability without an activation callback, attached to the HTML root of an uncomposed module. */
const rootTrait = (use: CapabilityUse, body: ComponentBody, unit: LoweredUnit, slotRoot = false) =>
  !use.callback &&
  (body.view.kind === 'element' ||
    (slotRoot && use.kind === 'accessible' && body.view.kind === 'slot')) &&
  (!unit.ir.components.length || unit.ir.components.some((child) => child.id === body.id));
/** Capability shapes the native backend realises, by kind. Every other use keeps the earlier emitter. */
export const NATIVE_CAPABILITIES: {
  readonly [K in CapabilityKind]?: (
    use: CapabilityUse<K>,
    body: ComponentBody,
    unit: LoweredUnit,
    slotRoot?: boolean
  ) => boolean;
} = {
  accessible: rootTrait,
  'control-label': rootTrait,
  // Host validation leaves a rule only on a root that carries the class binding.
  'style-rule': () => true,
};

export function localModuleBlocker(unit: LoweredUnit): string | undefined {
  const ir = unit.ir;
  const info = unit.bodies.get(ir.id)!;
  if (unit.description.language !== 'typescript') return 'language';
  if (ir.components.length) return 'components';
  if (ir.types.some((type) => type.kind === 'part' || type.kind === 'parts')) return 'part-type';
  if (ir.families?.length) return 'family';
  if (
    [...info.behaviors.values()].some((facts) =>
      [...facts.capOps].some((op) => !hasTsOperation(op))
    )
  )
    return 'capability-op';
  if (info.localOnly) return ir.keys.length ? 'local-keys' : undefined;
  const pairs = info.inputPublication.controlled;
  if (
    !ir.capabilities.every(
      <K extends CapabilityKind>(use: CapabilityUse<K>) =>
        NATIVE_CAPABILITIES[use.kind as K]?.(use, ir, unit) ?? false
    )
  )
    return 'capabilities';
  // Input acceptance can change a watched local even without an action commit.
  if (
    info.inputPublication.bindings.length &&
    affectedObservers(info.observers, info.inputPublication.bindings).length
  )
    return 'input-observer';
  if (ir.props.some((input) => input.controlMode && !inputShape(ir, input).presence))
    return 'control-presence';
  if (pairs.length > 1 && new Set(pairs.map((pair) => pair.local)).size !== pairs.length)
    return 'shared-controlled-local';
  if (!ownsInstance(ir)) {
    if (
      [...viewNodes(ir.view)].some(
        (node) => node.kind === 'child' || (node.kind === 'element' && node.activate)
      )
    )
      return 'view-child-or-activation';
    if (
      !ir.behaviors.every(
        (fn) =>
          !info.reachedBehaviors.has(fn.binding.id) || fn.phase === 'pure' || fn.phase === 'init'
      )
    )
      return 'reached-effect';
    return undefined;
  }
  if (ir.view.kind !== 'element' && ir.view.kind !== 'svg') return 'root-element';
  if (
    !ir.tasks.every(({ fn }) => {
      const facts = info.behaviors.get(fn)!;
      return (
        facts.task &&
        [...facts.awaits].every((key) => {
          const extern = unit.ir.externs.find((ext) => ext.binding.id === key)!;
          return extern.intrinsic
            ? extern.intrinsic === 'delay' && extern.params.length === 1
            : unit.reachedExterns.some((reached) => reached.extern.binding.id === key);
        })
      );
    })
  )
    return 'task-or-extern';
  if (
    !ir.behaviors.every(
      (fn) =>
        fn.phase !== 'action' ||
        !info.reachedBehaviors.has(fn.binding.id) ||
        info.behaviors.get(fn.binding.id)!.execution.resolved
    )
  )
    return 'unresolved-action';
  if (
    ![...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        node.kind === 'element' ||
        node.kind === 'svg' ||
        node.kind === 'geometry-choice' ||
        node.kind === 'slot' ||
        node.kind === 'child'
    )
  )
    return 'view-kind';
  return undefined;
}

/** A single root preference publisher, realized by the selected target binding. */
function supportsNativePreferences(
  unit: LoweredUnit,
  body: ComponentBody,
  capabilities: ReadonlySet<CapabilityKind>,
  slotRoot = false
): boolean {
  if (unit.description.realizations.preferences.role === 'unsupported') return false;
  if (
    (unit.ir.components.length &&
      (!unit.ir.components.some((child) => child.id === body.id) ||
        !capabilities.has('preferences'))) ||
    (body.view.kind !== 'element' && !(slotRoot && body.view.kind === 'slot'))
  )
    return false;
  if (body.capabilities.filter((cap) => cap.kind === 'preferences').length !== 1) return false;
  if (
    body.capabilities.some(
      (cap) =>
        cap.kind !== 'preferences' &&
        cap.kind !== 'focus' &&
        cap.kind !== 'accessible' &&
        cap.kind !== 'control-label' &&
        cap.kind !== 'trigger' &&
        cap.kind !== 'anatomy' &&
        cap.kind !== 'focusRoving' &&
        cap.kind !== 'focusEntry' &&
        cap.kind !== 'presence' &&
        cap.kind !== 'axis' &&
        cap.kind !== 'hitParticipation' &&
        cap.kind !== 'text-control' &&
        cap.kind !== 'material' &&
        cap.kind !== 'material-rule' &&
        cap.kind !== 'style-rule'
    )
  )
    return false;
  const preferences = capabilityOf(body.capabilities, 'preferences');
  if (!preferences) return false;
  if (preferences.callback || preferences.mode || preferences.policies) return false;
  const meta = preferences.meta;
  if (preferences.inputs.length || !meta?.publish || !meta.items?.length) return false;
  return ownsInstance(body);
}

export function supportsLocalModule(
  unit: LoweredUnit,
  options: boolean | LocalAdmissionOptions = false,
  anatomy = false
): boolean {
  const { ir } = unit;
  if (unit.description.language !== 'typescript') return false;
  const keyedChildren = typeof options === 'boolean' ? options : (options.keyedChildren ?? false);
  const dynamicChildKeys =
    typeof options === 'boolean' ? options : (options.dynamicChildKeys ?? false);
  const localOnlyContextKeys =
    typeof options === 'boolean' ? false : (options.localOnlyContextKeys ?? false);
  const capabilities = new Set<CapabilityKind>(
    typeof options === 'boolean' ? [] : (options.capabilities ?? [])
  );
  const elementActivate = typeof options === 'boolean' ? false : (options.elementActivate ?? false);
  const anatomyEnabled = typeof options === 'boolean' ? anatomy : (options.anatomy ?? false);
  const sharedControlledLocals =
    typeof options === 'boolean' ? false : (options.sharedControlledLocals ?? false);
  const slotRootEnabled = typeof options === 'boolean' ? anatomy : (options.slotRoot ?? false);

  if (isStandaloneNativeRoot(ir)) {
    return supportsLocalBody(
      unit,
      ir,
      elementActivate,
      anatomyEnabled,
      localOnlyContextKeys,
      sharedControlledLocals,
      slotRootEnabled,
      capabilities
    );
  }

  // TypeScript hosts lower keyed children natively: roots composing static,
  // prop-free leaves (including leaves that declare public signals), pure keys
  // reading live parent bindings, direct keyed children forwarding declared
  // props, and anatomy composition admitting family-owned child props with
  // cycle detection. A prop-free bare root-slot leaf and a child whose declared
  // props are all defaulted without explicit forwarding are admitted. Static
  // nested child graphs with declared props are admitted; prop-bearing child
  // signals, non-defaulted omitted child props and window inheritance remain
  // outside this admission.
  const children = new Map(ir.components.map((body) => [body.id, body]));
  if (children.size && !keyedChildren) return false;
  const richChild = anatomyEnabled && Boolean(ir.families?.length);
  const referenced = new Set<string>();
  if (richChild) {
    const active = new Set<string>();
    const admitted = new Set<string>();
    const admitRich = (body: ComponentBody): boolean => {
      if (active.has(body.id)) return false;
      if (admitted.has(body.id)) return true;
      active.add(body.id);
      for (const node of viewNodes(body.view)) {
        if (node.kind !== 'child') continue;
        const child = children.get(node.component);
        if (!child || unit.bodies.get(child.id)!.rendersWindow) return false;
        const supplied = new Set(node.props.map((item) => item.name));
        for (const prop of node.props) {
          if (!child.props.some((item) => item.name === prop.name)) return false;
        }
        for (const prop of child.props) {
          const { presence } = inputShape(ir, prop);
          if (supplied.has(prop.name)) {
            if (presence) return false;
          } else if (!presence && prop.default === undefined) {
            return false;
          }
        }
        if (!admitRich(child)) return false;
        referenced.add(child.id);
      }
      active.delete(body.id);
      admitted.add(body.id);
      return true;
    };
    if (!admitRich(ir)) return false;
  } else {
    const active = new Set<string>();
    const admitted = new Set<string>();
    const admitChildren = (body: ComponentBody): boolean => {
      if (active.has(body.id)) return false;
      if (admitted.has(body.id)) return true;
      active.add(body.id);
      for (const node of viewNodes(body.view)) {
        if (node.kind !== 'child') continue;
        const child = children.get(node.component);
        const key = body.behaviors.find((fn) => fn.binding.id === node.key);
        const staticKey = staticChildKey(trivialPureValue(key));
        const dynamicKey =
          dynamicChildKeys &&
          staticKey === undefined &&
          key?.phase === 'pure' &&
          key.params.length === 0 &&
          unit.bodies.get(body.id)!.reachedBehaviors.has(node.key);
        if (
          (staticKey === undefined && !dynamicKey) ||
          !child ||
          (node.props.length ? hasSlot(child.view) : false) ||
          (unit.bodies.get(child.id)!.rendersWindow && !capabilities.has('window'))
        )
          return false;
        if (node.props.length) {
          const supplied = new Set(node.props.map((item) => item.name));
          for (const prop of node.props) {
            if (!child.props.some((item) => item.name === prop.name)) return false;
          }
          for (const prop of child.props) {
            const { presence } = inputShape(ir, prop);
            if (supplied.has(prop.name)) {
              if (presence) return false;
            } else if (!presence && prop.default === undefined && !prop.controlMode) {
              return false;
            }
          }
          if (!admitChildren(child)) return false;
        } else {
          if (
            child.props.some((prop) => {
              const { presence } = inputShape(unit.ir, prop);
              return !presence && prop.default === undefined && !prop.controlMode;
            }) ||
            !admitChildren(child)
          )
            return false;
        }
        referenced.add(child.id);
      }
      active.delete(body.id);
      admitted.add(body.id);
      return true;
    };
    if (!admitChildren(ir)) return false;
  }
  return (
    children.size === referenced.size &&
    [ir, ...ir.components].every((body) =>
      supportsLocalBody(
        unit,
        body,
        elementActivate,
        anatomyEnabled,
        localOnlyContextKeys,
        sharedControlledLocals,
        slotRootEnabled,
        capabilities,
        body.id !== ir.id
      )
    )
  );
}

function supportsLocalBody(
  unit: LoweredUnit,
  ir: ComponentBody,
  elementActivate: boolean,
  anatomy: boolean,
  localOnlyContextKeys: boolean,
  sharedControlledLocals: boolean,
  slotRoot: boolean,
  capabilities: ReadonlySet<CapabilityKind>,
  composedChild = false
): boolean {
  const info = unit.bodies.get(ir.id)!;
  if (
    (!anatomy && unit.ir.types.some((type) => type.kind === 'part' || type.kind === 'parts')) ||
    (!anatomy && unit.ir.families?.length) ||
    [...info.behaviors.values()].some((facts) =>
      [...facts.capOps].some((op) => !isSupportedOperation(op, anatomy))
    )
  )
    return false;
  if (info.localOnly) return localOnlyContextKeys || !unit.ir.keys.length;
  const pairs = info.inputPublication.controlled;
  const sharedLocals =
    pairs.length > 1 && new Set(pairs.map((pair) => pair.local)).size !== pairs.length;
  const materialAllowed =
    capabilityOf(ir.capabilities, 'material') !== undefined &&
    supportsNativeMaterial(unit, ir, capabilities);
  const accessibilityCallback = ir.capabilities.some(
    (cap) => (cap.kind === 'accessible' || cap.kind === 'control-label') && Boolean(cap.callback)
  );
  const compositeOverlay =
    ir.capabilities.some((cap) => cap.kind === 'overlay') &&
    ir.capabilities.some(
      (cap) =>
        cap.kind === 'presence' ||
        cap.kind === 'positioning' ||
        cap.kind === 'focusScope' ||
        cap.kind === 'boundary'
    );
  if (compositeOverlay) {
    if (!supportsNativeOverlaySurface(unit, ir, info, anatomy, capabilities)) return false;
  } else if (
    (ir.capabilities.some((cap) => cap.kind === 'trigger') && !supportsNativeTrigger(unit, ir)) ||
    (ir.capabilities.some((cap) => cap.kind === 'focus') &&
      !supportsNativeFocus(unit, ir, composedChild)) ||
    (ir.capabilities.some((cap) => cap.kind === 'focusRoving') &&
      !supportsNativeFocusRoving(unit, ir, capabilities)) ||
    (ir.capabilities.some((cap) => cap.kind === 'focusEntry') &&
      !supportsNativeFocusEntry(unit, ir, capabilities)) ||
    (ir.capabilities.some((cap) => cap.kind === 'anatomy') &&
      (!anatomy || !supportsAnatomyCapabilities(unit, ir))) ||
    (ir.capabilities.some((cap) => cap.kind === 'preferences') &&
      !supportsNativePreferences(unit, ir, capabilities, slotRoot)) ||
    !ir.capabilities
      .filter(
        (cap) =>
          cap.kind !== 'anatomy' &&
          cap.kind !== 'trigger' &&
          cap.kind !== 'preferences' &&
          cap.kind !== 'focus' &&
          cap.kind !== 'focusRoving' &&
          cap.kind !== 'focusEntry'
      )
      .every(<K extends CapabilityKind>(use: CapabilityUse<K>) =>
        use.kind === 'material' || use.kind === 'material-rule'
          ? materialAllowed
          : use.kind === 'file-picker' || use.kind === 'image-view' || use.kind === 'text-control'
            ? supportsNativeCapabilities(unit, ir, info, capabilities, composedChild)
            : use.kind === 'accessible' || use.kind === 'control-label'
              ? accessibilityCallback
                ? supportsNativeAccessibility(unit, ir, info, capabilities)
                : (NATIVE_CAPABILITIES[use.kind as K]?.(use, ir, unit, slotRoot) ?? false)
              : use.kind === 'geometry'
                ? supportsNativeGeometry(unit, ir, info, capabilities)
                : use.kind === 'hitParticipation'
                  ? supportsNativeHitParticipation(unit, ir, info, capabilities)
                  : use.kind === 'positioning' || use.kind === 'focusScope'
                    ? supportsNativeViewInputs(unit, ir, info, capabilities, use.kind)
                    : use.kind === 'axis'
                      ? supportsNativeAxis(unit, ir, info, capabilities)
                      : use.kind === 'presence'
                        ? supportsNativePresence(ir, info, capabilities)
                        : use.kind === 'scroll'
                          ? supportsNativeScroll(unit, ir, info, capabilities)
                          : use.kind === 'window'
                            ? supportsNativeWindow(unit, ir, info, capabilities)
                            : use.kind === 'overlay'
                              ? supportsNativeOverlay(unit, ir, info, capabilities)
                              : (NATIVE_CAPABILITIES[use.kind as K]?.(use, ir, unit) ?? false)
      )
  )
    return false;
  // Input acceptance can change a watched local even without an action commit.
  if (
    ir.props.some((input) => input.controlMode && !inputShape(unit.ir, input).presence) ||
    (sharedLocals && !sharedControlledLocals) ||
    (pairs.length > 1 && new Set(pairs.map((pair) => pair.prop)).size !== pairs.length)
  )
    return false;
  if (!ownsInstance(ir, elementActivate))
    return (
      !hasElementActivate(ir) &&
      ir.behaviors.every(
        (fn) =>
          !info.reachedBehaviors.has(fn.binding.id) || fn.phase === 'pure' || fn.phase === 'init'
      )
    );
  const admittedSlotRoot = slotRoot && ir.view.kind === 'slot' && !ir.connections?.length;
  const admittedSvgRoot =
    ir.view.kind === 'svg' && !ir.connections?.length && !ir.capabilities.length;
  const restrictedSlotRoot =
    ir.view.kind === 'slot' &&
    !ir.connections?.length &&
    !ir.unmounted?.length &&
    !ir.projections.length &&
    !ir.tasks.some(({ lifetime }) => lifetime === 'view');
  return (
    (ir.view.kind === 'element' || admittedSvgRoot || admittedSlotRoot || restrictedSlotRoot) &&
    ir.tasks.every(({ fn }) => {
      const facts = info.behaviors.get(fn)!;
      return (
        facts.task &&
        [...facts.awaits].every((key) => {
          const extern = unit.ir.externs.find((ext) => ext.binding.id === key)!;
          // Binding rejects a reached extern this target does not declare.
          return extern.intrinsic
            ? extern.intrinsic === 'delay' && extern.params.length === 1
            : unit.reachedExterns.some((reached) => reached.extern.binding.id === key);
        })
      );
    }) &&
    ir.behaviors.every(
      (fn) =>
        fn.phase !== 'action' ||
        !info.reachedBehaviors.has(fn.binding.id) ||
        info.behaviors.get(fn.binding.id)!.execution.resolved
    ) &&
    [...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        node.kind === 'element' ||
        node.kind === 'svg' ||
        node.kind === 'geometry-choice' ||
        node.kind === 'slot' ||
        node.kind === 'child'
    )
  );
}

interface ModuleAnatomyFamily {
  readonly family: AnatomyFamilyIR;
  readonly table: string;
  readonly channel: ts.Expression;
  readonly slot: string;
}

interface BodyAnatomyClaim {
  readonly family: ModuleAnatomyFamily;
  readonly role: string;
  readonly roleSpec: AnatomyRole;
  readonly partName: string;
  readonly subs: readonly PartSubscription[];
}

export function lowerLocalModule(
  unit: LoweredUnit,
  bindHost: LocalHostBinding,
  options: {
    validate?: (ir: LoweredUnit['ir'], analysis: BodyAnalysis) => void;
    bindings?: EsmExternBindings;
    identifierExports?: boolean;
    publicName?: string;
    localName?: string;
    trustedHostTypes?: boolean;
    keyedChildren?: boolean;
    dynamicChildKeys?: boolean;
    localOnlyContextKeys?: boolean;
    capabilities?: readonly CapabilityKind[];
    elementActivate?: boolean;
    slotRoot?: boolean;
    anatomy?: boolean;
    sharedControlledLocals?: boolean;
    reservedGlobals?: readonly string[];
  } = {}
): ts.SourceFile | undefined {
  if (
    !supportsLocalModule(unit, {
      keyedChildren: options.keyedChildren,
      dynamicChildKeys: options.dynamicChildKeys,
      localOnlyContextKeys: options.localOnlyContextKeys,
      capabilities: options.capabilities,
      elementActivate: options.elementActivate,
      slotRoot: options.slotRoot,
      anatomy: options.anatomy,
      sharedControlledLocals: options.sharedControlledLocals,
    })
  )
    return undefined;
  const ir = unit.ir;
  const names = new NameAllocator();
  for (const name of [
    'Object',
    'Symbol',
    'Number',
    'String',
    'Array',
    'BigUint64Array',
    'Float64Array',
    'undefined',
    'ReturnType',
    'AbortSignal',
    'performance',
    'HTMLElement',
  ])
    names.take(name);
  for (const name of options.reservedGlobals ?? []) names.take(name);
  const imports = new ImportBag(names);
  const claim = moduleExports(unit);
  const componentBodies = isStandaloneNativeRoot(ir) ? [ir] : [ir, ...ir.components];
  const components = componentBodies.map((body) => {
    const component =
      body === ir
        ? ir
        : ({
            ...body,
            version: ir.version,
            ...(ir.families ? { families: ir.families } : {}),
            types: ir.types,
            keys: ir.keys,
            externs: ir.externs,
            components: [],
          } satisfies LoweredUnit['ir']);
    const info = unit.bodies.get(body.id)!;
    options.validate?.(component, info);
    const publicName = body === ir ? (options.publicName ?? ir.name) : body.name;
    if (!IDENT_RE.test(publicName))
      unsupportedHostName(
        unit.target,
        publicName,
        body.source,
        'A component export requires a native identifier.',
        [body.id]
      );
    // An accessible, labelling, anatomy, or preferences root keeps the shared press recognizer and its eligibility.
    const click =
      body.capabilities.some((cap) => cap.kind === 'anatomy' || cap.kind === 'trigger') ||
      capabilityOf(body.capabilities, 'accessible') ||
      capabilityOf(body.capabilities, 'control-label') ||
      capabilityOf(body.capabilities, 'focus') ||
      capabilityOf(body.capabilities, 'preferences') ||
      capabilityOf(body.capabilities, 'material') ||
      capabilityOf(body.capabilities, 'overlay') ||
      capabilityOf(body.capabilities, 'scroll')
        ? undefined
        : buttonCommit(component);
    const inputGroups = !click && body.connections ? domInputGroups(body.connections) : undefined;
    if (inputGroups && inputGroups.size !== body.connections?.length) names.take('globalThis');

    // Reserve exported bindings before allocating module keys or private locals.
    const resetCmd = capabilityOf(body.capabilities, 'file-picker')?.meta?.reset;
    const focusCmd = capabilityOf(body.capabilities, 'focus')?.meta?.command;
    const hasHandle = Boolean(
      body.projections.length || body.actions.length || resetCmd || focusCmd
    );
    const propsName = names.take(`${publicName}Props`);
    const handleTypeName = hasHandle ? names.take(`${publicName}Handle`) : '';
    const projectionName = hasHandle ? names.take(`${publicName}Projection`) : '';
    const localName = names.take((body === ir ? options.localName : undefined) ?? publicName);
    const hasChildren = hasSlot(body.view);
    const props = names.take(
      hasChildren || body.props.length || info.reservedProps.length ? 'props' : '_props'
    );
    const isPublicModule = !info.localOnly && ownsInstance(body, options.elementActivate);
    const host = bindHost({
      names,
      imports,
      localName,
      authoredName: body.name,
      propsName,
      props,
      hasChildren,
      hasEvents: Boolean(click || hasElementActivate(body)),
      hasOwner: isPublicModule,
      projectsInputs: !inputCell(info) && projectsInputs(component, info),
      trustedHostTypes: options.trustedHostTypes ?? false,
    });
    return {
      ir: component,
      info,
      publicName,
      propsName,
      handleTypeName,
      projectionName,
      localName,
      host,
      click,
      inputGroups,
      isPublicModule,
      hasHandle,
    };
  });
  if (
    components.some(
      ({ ir: body, host }) => capabilityOf(body.capabilities, 'material') && !host.commitView
    )
  )
    return undefined;
  const root = components[0]!;
  const data: DataContext = {
    ir,
    dataUsage: allocDataUsage(ir, names),
    needSameTokens: false,
    sameTokensName: names.take('sameTokens'),
  };
  const typeOf = (type: ValueType) => tsTypeNode(data, type);
  const support = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  const readValue = moduleValueReader(data, support);
  const externs = bindTaskExterns(
    unit,
    data,
    names,
    imports,
    options.bindings,
    claim,
    options.identifierExports
  );
  for (const {
    ir: component,
    publicName,
    propsName,
    host,
    hasHandle,
    handleTypeName,
    projectionName,
  } of components) {
    claim(publicName, component.id, component.source);
    if (host.inputAbsence === 'own-property') claim(propsName, component.id, component.source);
    if (hasHandle) {
      claim(handleTypeName, component.id, component.source);
      claim(projectionName, component.id, component.source);
    }
  }
  const usedKeys = new Set(
    [ir, ...ir.components].flatMap((body) => [
      ...body.consumes.map((item) => item.key),
      ...body.provides.map((item) => item.key),
    ])
  );
  const contextKeys = new Map<string, ts.Expression>();
  for (const key of ir.keys) {
    if (key.exportName === undefined && !usedKeys.has(key.binding.id)) continue;
    const raw = id('$contextValue'),
      left = id('$contextLeft'),
      right = id('$contextRight'),
      origin = f.createStringLiteral(`Context ${JSON.stringify(key.debugName)}`),
      check = f.createArrowFunction(
        undefined,
        undefined,
        [param('$contextValue')],
        undefined,
        undefined,
        readValue(key.binding.type, raw, origin)
      ),
      same = f.createArrowFunction(
        undefined,
        undefined,
        [param('$contextLeft'), param('$contextRight')],
        undefined,
        undefined,
        lowerEquality(data, key.binding.type, left, right, true)
      );
    contextKeys.set(
      key.binding.id,
      root.host.contextKey(key, typeOf(key.binding.type), check, same)
    );
  }
  const anatomyFamilies = new Map<string, ModuleAnatomyFamily>();
  const anatomyDeclarations: ts.Statement[] = [];
  for (const family of ir.families ?? []) {
    if (!root.host.anatomy) throw new TypeError('Expected an admitted native anatomy host.');
    const base = family.debugName.replace(/[^a-zA-Z0-9_$]+/g, '_');
    const title = base ? `${base[0]!.toUpperCase()}${base.slice(1)}` : 'Family';
    const table = names.take(`${title}Parts`);
    const channelName = names.take(`${title}Domain`);
    const slot = `part_${family.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const channel = root.host.anatomy.family(table, channelName);
    anatomyDeclarations.push(
      f.createInterfaceDeclaration(
        undefined,
        table,
        undefined,
        undefined,
        family.roles.map((role) =>
          readonlyField(
            role.name,
            f.createTypeLiteralNode([
              ...role.states.map((state) =>
                readonlyField(
                  state.name,
                  f.createFunctionTypeNode(undefined, [], typeOf(state.type))
                )
              ),
              ...role.actions.map((action) =>
                readonlyField(
                  action.name,
                  f.createFunctionTypeNode(
                    undefined,
                    action.params.map((type, index) => param(`a${index}`, typeOf(type))),
                    f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
                  )
                )
              ),
              ...(role.focusSelf
                ? [
                    readonlyField(
                      'focusSelf',
                      f.createFunctionTypeNode(
                        undefined,
                        [
                          f.createParameterDeclaration(
                            undefined,
                            undefined,
                            'options',
                            f.createToken(ts.SyntaxKind.QuestionToken),
                            f.createTypeReferenceNode(
                              imports.add(
                                '@proto.ui/compiler/support/traits',
                                'FocusRequestOptions',
                                'FocusRequestOptions',
                                true
                              )
                            )
                          ),
                        ],
                        f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
                      )
                    ),
                  ]
                : []),
            ])
          )
        )
      )
    );
    anatomyFamilies.set(family.id, { family, table, channel, slot });
  }
  const componentNames = new Map(components.map(({ ir, localName }) => [ir.id, localName]));
  const childBodies = new Map(components.map(({ ir }) => [ir.id, ir]));
  const bodies = components.map((component) =>
    lowerLocalBody({
      ...component,
      unit,
      names,
      imports,
      data,
      externs,
      contextKeys,
      anatomyFamilies,
      componentNames,
      childBodies,
      trustedHostTypes: options.trustedHostTypes ?? false,
    })
  );
  const partAliases: ts.Statement[] = [];
  ir.types.forEach((dt, index) => {
    if (dt.kind !== 'part' && dt.kind !== 'parts') return;
    const usage = data.dataUsage.get(`data:${index}`)!;
    if (!usage.used) return;
    const family = anatomyFamilies.get(dt.family)!;
    const lease = f.createFunctionTypeNode(
      undefined,
      [],
      f.createIndexedAccessTypeNode(f.createTypeReferenceNode(family.table), textType(dt.role))
    );
    partAliases.push(
      f.createTypeAliasDeclaration(
        undefined,
        usage.alias,
        undefined,
        dt.kind === 'part' ? lease : readonlyArray(f.createParenthesizedType(lease))
      )
    );
  });
  const hostDeclarations = components.flatMap(({ host }) => host.declarations?.() ?? []);
  return sourceFile(
    [
      ...imports.declarations(),
      ...anatomyDeclarations,
      ...hostDeclarations,
      ...lowerDataDeclarations(data),
      ...partAliases,
      ...externs.declarations,
      ...bodies.flat(),
    ],
    `${root.publicName}${unit.description.fileExtension}`
  );
}

function lowerLocalBody({
  ir,
  info,
  publicName,
  handleTypeName,
  projectionName,
  localName,
  host,
  click,
  inputGroups,
  isPublicModule,
  hasHandle,
  unit,
  names,
  imports,
  data,
  externs,
  contextKeys,
  anatomyFamilies,
  componentNames,
  childBodies,
  trustedHostTypes,
}: {
  ir: LoweredUnit['ir'];
  unit: LoweredUnit;
  info: BodyAnalysis;
  publicName: string;
  handleTypeName: string;
  projectionName: string;
  localName: string;
  host: LocalHost;
  click: ReturnType<typeof buttonCommit>;
  inputGroups: ReturnType<typeof domInputGroups> | undefined;
  isPublicModule: boolean;
  hasHandle: boolean;
  names: NameAllocator;
  imports: ImportBag;
  data: DataContext;
  externs: ReturnType<typeof bindTaskExterns>;
  contextKeys: ReadonlyMap<string, ts.Expression>;
  anatomyFamilies: ReadonlyMap<string, ModuleAnatomyFamily>;
  componentNames: ReadonlyMap<string, string>;
  childBodies: ReadonlyMap<string, ComponentBody>;
  trustedHostTypes: boolean;
}): readonly ts.Statement[] {
  const publicOwner = isPublicModule ? host.publicOwner : undefined;
  const focus = capabilityOf(ir.capabilities, 'focus');
  const focusRovingCap = capabilityOf(ir.capabilities, 'focusRoving');
  const captureInRender = !publicOwner && host.inputAbsence === 'defined-value';
  const scroll = capabilityOf(ir.capabilities, 'scroll');
  const scrollGeometryName = scroll ? names.take('$geometry') : undefined;
  const scrollRevisionName = scroll ? names.take('$revision') : undefined;
  const windowCap = capabilityOf(ir.capabilities, 'window');
  const windowName = windowCap ? names.take('$window') : undefined;
  const windowRequestName = windowCap ? names.take('$windowRequest') : undefined;
  const windowRenderRequestName =
    windowCap && host.dynamicGeometryRevision ? names.take('$req') : windowRequestName;
  const windowRenderItem =
    info.rendersWindow && host.windowRenderItem ? host.windowRenderItem() : undefined;
  if (info.rendersWindow && !windowRenderItem)
    reject(
      'host-lowering',
      windowCap?.source ?? ir.source,
      `${unit.description.name} host binding has no window materializer input.`,
      [ir.id]
    );
  let windowRefresh: { trigger: ts.Expression } | undefined;
  const typeOf = (type: ValueType) => tsTypeNode(data, type);
  const support = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  const readValue = moduleValueReader(data, support);
  const functions = new Map(
    ir.behaviors
      .filter((fn) => info.reachedBehaviors.has(fn.binding.id))
      .map((fn) => [fn.binding.id, fn])
  );
  const fnNames = new Map([...functions].map(([key, fn]) => [key, names.take(fn.binding.name)]));
  const grouped = new Set(isPublicModule ? info.publicationCells.flat() : []);
  const joined = inputCell(info);
  const dynamic = controlledInputs(ir, info);
  const fixed = ir.props.filter((input) => input.controlMode === 'fixed-instance');
  const hasFallback = ir.props.some((input) => input.empty === 'fallback');
  const admitsInputs = fixed.length > 0 || hasFallback;
  const prevInput = hasFallback ? id(names.take('$prev')) : undefined;
  const published =
    (dynamic.size || admitsInputs) && host.inputAbsence === 'own-property'
      ? id(names.take('$published'))
      : undefined;
  const inputObservers = publicOwner
    ? affectedObservers(info.observers, info.inputPublication.bindings)
    : [];
  const observedReads = new Set(
    inputObservers.flatMap(({ watched }) =>
      watched.flatMap((key) => [...info.observers.reads.get(key)!])
    )
  );
  const select = (binding: Binding) => {
    const props = dynamic.get(binding.id);
    return published && props
      ? {
          inputs: published,
          value: inputSelector(props, (a, b) => lowerEquality(data, binding.type, a, b, true)),
          previous: observedReads.has(binding.id),
        }
      : undefined;
  };
  const providerReads = ir.provides.map(({ fn }) => info.behaviors.get(fn)!.reads);
  const fields = new Map(
    ir.fields.map((field) => {
      const key = field.binding.id;
      return [
        key,
        {
          field,
          storage: host.storage(
            names.take(field.binding.name),
            typeOf(field.binding.type),
            info.writtenFields.has(key) && !grouped.has(key),
            field.binding.name,
            select(field.binding)
          ),
        },
      ] as const;
    })
  );
  const inputs: ts.Statement[] = [];
  const inputReads = new Map<string, ts.Expression>();
  const controlledNames = new Map<string, string>();
  const inputPlaces = new Map<string, ts.Expression>();
  for (const input of ir.props) {
    const { inner, presence, domain } = inputShape(ir, input);
    if (input.controlMode) controlledNames.set(input.id, input.name);
    const type = input.options ? f.createUnionTypeNode(input.options.map(textType)) : typeOf(inner);
    const raw = host.input({
      name: input.name,
      domain,
      type,
      optional: presence || input.default !== undefined,
      ...(input.empty === 'fallback' ? { fallback: true } : {}),
      ...(input.default
        ? {
            defaultValue: literalNode(input.default),
            defaultFactory: input.default.kind === 'tokens' || input.default.kind === 'numbers',
          }
        : {}),
    });
    const name = names.take(input.name);
    const value = lowerInputRead(
      ir,
      input,
      raw,
      f.createStringLiteral(
        `${host.inputAbsence === 'own-property' ? publicName : localName}.${input.name}`
      ),
      support,
      trustedHostTypes,
      host.inputAbsence,
      input.empty === 'fallback'
        ? (host.hasFallbackInput?.(input.name) ?? host.hasOwnInput?.(input.name))
        : host.hasOwnInput?.(input.name),
      readValue,
      prevInput
    );
    inputs.push(variable(name, value));
    inputReads.set(input.id, value);
    inputPlaces.set(input.id, id(name));
  }
  const hasTrigger = ir.capabilities.some((cap) => cap.kind === 'trigger');
  const triggerParentKey = hasTrigger ? '__puiTriggerParent' : undefined;
  if (triggerParentKey) {
    const raw = host.input({
      name: 'puiTriggerParent',
      type: f.createTypeReferenceNode(
        imports.add('@proto.ui/compiler/support/traits', 'TriggerRoute', 'TriggerRoute', true)
      ),
      optional: true,
    });
    const name = names.take('puiTriggerParent');
    inputs.push(variable(name, raw));
    inputReads.set(triggerParentKey, raw);
    inputPlaces.set(triggerParentKey, id(name));
  }
  const reservedProps = new Map<string, ts.Expression>();
  for (const name of info.reservedProps) {
    if (name !== 'preferenceSource' || !Object.hasOwn(TRAIT_PROP_TYPES, name)) continue;
    const [module, symbol] = TRAIT_PROP_TYPES[name as TraitProp];
    const type = f.createTypeReferenceNode(
      imports.add(`@proto.ui/compiler/support/${module}`, symbol, symbol, true)
    );
    reservedProps.set(name, host.input({ name, type, optional: true }));
  }
  const material = capabilityOf(ir.capabilities, 'material');
  const materialRules = ir.capabilities.filter(
    (cap): cap is CapabilityUse<'material-rule'> => cap.kind === 'material-rule'
  );
  const preferenceSourceRaw = reservedProps.get('preferenceSource');
  let materialProviderRaw: ts.Expression | undefined;
  if (material) {
    materialProviderRaw = host.input({
      name: 'materialProvider',
      type: f.createTypeReferenceNode(
        imports.add(
          '@proto.ui/compiler/support/material',
          'MaterialHostProvider',
          'MaterialHostProvider',
          true
        )
      ),
      optional: true,
    });
  }
  const hasReservedInputs = reservedProps.size > 0 || materialProviderRaw !== undefined;
  const liveHostInputs = publicOwner && host.inputAbsence === 'defined-value' && ir.props.length;
  const renderInputs = names.take('$renderInputs');
  const models = new Map(
    ir.controlled?.map(({ signal, prop }) => [signal, controlledNames.get(prop)!])
  );
  const signals = new Map<string, (value: () => ts.Expression) => ts.Expression>();
  const current = names.take('$inputs');
  const listeners: ts.PropertyAssignment[] = [];
  for (const { id: target, name, type } of ir.signals) {
    const unit = type === 'unit';
    const callback = host.signal(
      { name, type: typeOf(type), unit, model: models.get(target) },
      publicName
    );
    if (!callback) continue;
    if (typeof callback === 'function') {
      signals.set(target, (value) => callback(unit ? [] : [value()]));
      continue;
    }
    if (!publicOwner) {
      inputs.push(exprStmt(callback));
      continue;
    }
    let key = names.take(`$signal_${name}`);
    while (ir.props.some((p) => p.name === key)) key = names.take(`$signal_${name}`);
    signals.set(target, (value) =>
      f.createCallChain(
        member(id(current), key),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        unit ? [] : [value()]
      )
    );
    listeners.push(property(key, callback));
  }
  const readsListener = listeners.length > 0;
  const appearance = () =>
    host.appearance(f.createTypeReferenceNode(projectionName), `${publicName}.appearance`);
  if (fixed.length && ir.projections.length) listeners.push(property('appearance', appearance()));
  const contexts = ir.consumes.map((item) => item.binding);
  const bindings: readonly Binding[] = [
    ...ir.props,
    ...ir.fields.map((field) => field.binding),
    ...contexts,
  ];
  const captured = (fn: string) =>
    bindings.filter((binding) => info.behaviors.get(fn)!.reads.has(binding.id));
  type Environment = Map<string, ts.Expression>;
  const live: Environment = new Map([
    ...inputPlaces,
    ...[...fields].map(([key, field]) => [key, field.storage.live] as const),
  ]);
  const rendered: Environment = new Map([
    ...inputPlaces,
    ...[...fields].map(([key, field]) => [key, field.storage.rendered] as const),
  ]);
  const contextReads: ts.Statement[] = [],
    sources: ts.PropertyAssignment[] = [],
    observedValues: ts.PropertyAssignment[] = [];
  // An observed Context value joins the input record its observers compare.
  const observedContexts = new Map<string, string>();
  const watching = publicOwner?.observe ? observedValues : [];
  const logicalContexts: Environment = new Map();
  const acceptedContexts = new Map<string, (inputs: ts.Expression) => ts.Expression>();
  for (const context of ir.consumes) {
    const key = contextKeys.get(context.key),
      keyInfo = ir.keys.find((item) => item.binding.id === context.key);
    if (!key || !keyInfo)
      throw new TypeError(`Unknown Context key ${context.key} for ${context.binding.id}.`);
    let name = names.take(`context_${context.binding.name}`);
    while (ir.props.some((p) => p.name === name)) name = names.take(name);
    const read = host.contextRead(
        key,
        typeOf(context.optional ? keyInfo.binding.type : context.binding.type),
        keyInfo.debugName,
        `${publicName}.${context.binding.name}`,
        Boolean(context.optional)
      ),
      reference = id(name);
    contextReads.push(variable(name, read.initialize));
    let value: ts.Expression, display: string | undefined;
    if (read.rendered) {
      display = names.take(`${name}Value`);
      contextReads.push(variable(display, read.rendered(reference)));
      value = id(display);
    } else value = read.value(reference);
    if (publicOwner) sources.push(property(name, reference));
    if (observedReads.has(context.binding.id)) {
      let key = display ?? names.take(`${name}Value`);
      while (ir.props.some((p) => p.name === key)) key = names.take(key);
      observedContexts.set(context.binding.id, key);
      observedValues.push(property(key, value));
    }
    const accepted = (inputs: ts.Expression) => read.value(member(inputs, name));
    acceptedContexts.set(context.binding.id, accepted);
    // Logical reads stay live: an owner reads its accepted record, anything else the source.
    logicalContexts.set(
      context.binding.id,
      publicOwner ? accepted(id(current)) : read.value(reference)
    );
    live.set(context.binding.id, value);
    rendered.set(context.binding.id, value);
  }
  const inputObject = (values: ReadonlyMap<string, ts.Expression>) =>
    f.createObjectLiteralExpression(
      [
        ...ir.props.map((input) => property(input.name, values.get(input.id)!)),
        ...(triggerParentKey ? [property('puiTriggerParent', values.get(triggerParentKey)!)] : []),
        ...[...reservedProps].map(([name, value]) => property(name, value)),
        ...(materialProviderRaw ? [property('materialProvider', materialProviderRaw)] : []),
        ...listeners,
        ...(admitsInputs && published ? [] : sources),
      ],
      true
    );
  const ownerInputs = (places: Environment) =>
    ir.props.length || hasReservedInputs || listeners.length || sources.length || triggerParentKey
      ? inputObject(places)
      : id('undefined');
  const anatomySupport = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/anatomy', name, name, typeOnly));
  const claims: BodyAnatomyClaim[] = ir.capabilities.flatMap((cap) => {
    if (cap.kind !== 'anatomy' || cap.meta?.role === undefined) return [];
    const family = anatomyFamilies.get(cap.meta.family)!;
    const role = cap.meta.role;
    const roleSpec = family.family.roles.find((entry) => entry.name === role)!;
    return [
      {
        family,
        role,
        roleSpec,
        partName: names.take(`$${family.slot}`),
        subs: cap.meta.subscriptions ?? [],
      },
    ];
  });
  const bodyParts = new Map<string, ts.Expression>(
    claims.map((claim) => [claim.family.family.id, id(claim.partName)])
  );
  const fnParts = (fnId: string) => {
    const ops = info.behaviors.get(fnId)?.capOps;
    return ops ? claims.filter((claim) => ops.has(`anatomy:${claim.family.family.id}`)) : [];
  };
  const anatomySetup: ts.Statement[] = [];
  for (const claim of claims) {
    anatomySetup.push(
      host.stable(
        claim.partName,
        f.createNewExpression(
          anatomySupport('PartParticipant'),
          [f.createTypeReferenceNode(claim.family.table), textType(claim.role)],
          [
            f.createStringLiteral(claim.role),
            claim.role === 'root' ? f.createTrue() : f.createFalse(),
          ]
        )
      )
    );
    if (claim.role !== 'root') {
      if (!host.anatomy) throw new TypeError('Expected an admitted native anatomy host.');
      anatomySetup.push(
        ...host.anatomy.bind(claim.family.channel, id(claim.partName), `$inj_${claim.family.slot}`)
      );
    }
  }
  const invoke = (
    fn: string,
    values: readonly ts.Expression[],
    environment: Environment,
    parts: ReadonlyMap<string, ts.Expression> = bodyParts
  ): ts.Expression => {
    const behavior = functions.get(fn)!;
    if (!behavior) throw new TypeError(`Unknown reached behavior ${fn}.`);
    const value = trivialPureValue(behavior);
    if (value) return expression(value, environment, new Map(), parts);
    const closure =
      behavior.phase === 'action'
        ? []
        : [
            ...captured(fn).map((binding) => environment.get(binding.id)!),
            ...fnParts(fn).map((claim) => parts.get(claim.family.family.id)!),
          ];
    return call(id(fnNames.get(fn)!), [...closure, ...values]);
  };
  const expression = (
    value: Expr,
    environment: Environment,
    locals: ReadonlyMap<string, string>,
    parts: ReadonlyMap<string, ts.Expression> = bodyParts,
    scope?: NameAllocator
  ): ts.Expression =>
    lowerExpression(value, {
      prepared(ref) {
        const slot = locals.get(ref.slot);
        if (!slot) reject('ir-shape', ir.source, 'Prepared operand has no local slot.');
        return f.createElementAccessExpression(f.createNonNullExpression(id(slot)), ref.index);
      },
      reference(ref) {
        if (ref.kind === 'derived') return invoke(ref.id, [], environment, parts);
        if (ref.kind === 'ref') {
          const name = locals.get(ref.id);
          if (!name) throw new TypeError(`Unknown local reference ${ref.id}.`);
          return id(name);
        }
        const result = environment.get(ref.id);
        if (!result) throw new TypeError(`Unknown local component binding ${ref.id}.`);
        return result;
      },
      invoke(fn, args) {
        return invoke(fn, args, environment, parts);
      },
      equal(expr, left, right) {
        return lowerCheckedEquality(data, unit, expr, left, right);
      },
      capability(expr, args) {
        if (expr.cap !== 'anatomy')
          reject(
            'host-lowering',
            expr.source ?? ir.source,
            `Local TypeScript backend has no ${expr.cap}.${expr.op} realization.`
          );
        const lit = (node?: Expr) =>
          node?.kind === 'lit' && node.value.kind === 'text' ? node.value.value : '';
        if (expr.op === 'partsOf') {
          const part = parts.get(lit(expr.args[0]));
          if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
          return call(member(part, 'partsOf'), [args[1]!]);
        }
        if (expr.op === 'indexOfSelf') {
          const part = parts.get(lit(expr.args[0]));
          if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
          return call(member(part, 'indexOfSelf'));
        }
        if (expr.op === 'idOfSelf') {
          const part = parts.get(lit(expr.args[0]));
          if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
          return call(member(part, 'idOfSelf'));
        }
        if (expr.op === 'length') return member(args[0]!, 'length');
        if (expr.op === 'at')
          return f.createNonNullExpression(f.createElementAccessExpression(args[0]!, args[1]!));
        if (expr.op === 'partId')
          return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'readPartId')), [
            args[0]!,
          ]);
        if (expr.op === 'get') return call(member(call(args[0]!), lit(expr.args[1])));
        if (expr.op === 'indexOfId')
          return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'indexOfPartId')), [
            args[0]!,
            args[1]!,
          ]);
        if (expr.op === 'step')
          return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'stepOrderedParts')), [
            args[0]!,
            args[1]!,
            args[2]!,
            args[3]!,
          ]);
        if (expr.op === 'matchPrefix') {
          const stateName = lit(expr.args[1]);
          const item = (scope ? scope.scope() : names.scope()).take('$p');
          return call(
            id(imports.add('@proto.ui/compiler/support/anatomy', 'matchOrderedPartsPrefix')),
            [
              args[0]!,
              functionArrow([param(item)], call(member(id(item), stateName))),
              args[2]!,
              args[3]!,
            ]
          );
        }
        if (expr.op === 'tableCell') {
          const part = parts.get(lit(expr.args[0]));
          if (!part) reject('ir-shape', expr.source ?? ir.source, 'Unknown anatomy family.');
          const rowRole = lit(expr.args[1]);
          const cellRole = lit(expr.args[2]);
          const rowIdState = lit(expr.args[3]);
          const rowSpanState = lit(expr.args[4]);
          const colSpanState = lit(expr.args[5]);
          const cellParam = (scope ? scope.scope() : names.scope()).take('$c');
          const readCellState = (name: string) =>
            functionArrow([param(cellParam)], call(member(id(cellParam), name)));
          return call(id(imports.add('@proto.ui/compiler/support/anatomy', 'computeTableCell')), [
            call(member(part, 'partsOf'), [f.createStringLiteral(rowRole)]),
            call(member(part, 'partsOf'), [f.createStringLiteral(cellRole)]),
            readCellState(rowIdState),
            rowSpanState ? readCellState(rowSpanState) : id('undefined'),
            colSpanState ? readCellState(colSpanState) : id('undefined'),
            args[6]!,
          ]);
        }
        if (expr.op === 'where' || expr.op === 'indexOfState') {
          const stateName = lit(expr.args[1]);
          const receiver = unit.expressionTypes.get(expr.args[0]!);
          const receiverData = receiver ? lookupDataType(ir.types, receiver) : undefined;
          const stateType =
            receiverData?.kind === 'parts'
              ? ir.families
                  ?.find((fam) => fam.id === receiverData.family)
                  ?.roles.find((role) => role.name === receiverData.role)
                  ?.states.find((state) => state.name === stateName)?.type
              : undefined;
          const item = (scope ? scope.scope() : names.scope()).take('$p');
          const same = lowerEquality(
            data,
            stateType,
            call(member(call(id(item)), stateName)),
            args[2]!,
            true
          );
          return call(member(args[0]!, expr.op === 'where' ? 'filter' : 'findIndex'), [
            functionArrow([param(item)], same),
          ]);
        }
        reject(
          'host-lowering',
          expr.source ?? ir.source,
          `Local TypeScript backend has no anatomy.${expr.op} realization.`
        );
      },
      tagged(expr) {
        const type = lookupDataType(ir.types, expr.type);
        return {
          discriminant: type?.kind === 'tagged' ? type.discriminant : 'kind',
          presence: type?.kind === 'presence',
        };
      },
    });
  const checkFieldWrite = (
    targetId: string,
    value: ts.Expression,
    source?: SourceSpan
  ): ts.Expression => {
    const entry = fields.get(targetId);
    if (!entry?.field.constraints) return value;
    const isList = lookupDataType(ir.types, entry.field.binding.type)?.kind === 'number-list';
    return withOrigin(
      call(support(isList ? 'checkConstrainedNumberList' : 'checkConstrainedNumber'), [
        value,
        constraintLiteral(entry.field.constraints),
        f.createStringLiteral(`${publicName}.${entry.field.binding.name}`),
      ]),
      source ?? entry.field.binding.source,
      entry.field.binding.name
    );
  };
  const statements = (
    list: readonly Stmt[],
    environment: Environment,
    locals: Map<string, string>,
    scope: NameAllocator,
    previous: ReadonlyMap<string, ts.Expression> = new Map(),
    failure?: (statement: Extract<Stmt, { kind: 'fail' }>) => readonly ts.Statement[],
    extensions: {
      set?: (target: string, value: ts.Expression, scope: NameAllocator) => readonly ts.Statement[];
      commit?: TsCommit;
      task?: TsTaskNodes;
    } = {},
    parts: ReadonlyMap<string, ts.Expression> = bodyParts
  ): ts.Statement[] => {
    const ex = (value: Expr) => expression(value, environment, locals, parts, scope);
    return lowerTsStatements(list, scope, {
      expression: ex,
      typeOf,
      locals,
      commit: extensions.commit,
      bind: (binding, name) => locals.set(binding.id, name),
      labelHint: (label) => label,
      leaf: (stmt, inner) => {
        if (stmt.kind === 'set') {
          const checked = checkFieldWrite(stmt.target, ex(stmt.value), stmt.source);
          return extensions.set
            ? extensions.set(stmt.target, checked, inner)
            : fields.get(stmt.target)!.storage.write(checked);
        }
        if (stmt.kind === 'call' && (!stmt.effect || stmt.effect === 'invoke'))
          return [exprStmt(invoke(stmt.fn, stmt.args.map(ex), environment, parts))];
        if (stmt.kind === 'fail' && failure) return failure(stmt);
        if (stmt.kind === 'commit' && !stmt.effects.length) {
          if (!host.notify || !stmt.fields.length) return [];
          const changed = stmt.fields.map((field) => {
            const before = previous.get(field);
            if (!before)
              reject('ir-shape', stmt.source, 'Local commit has no captured prior field.', [field]);
            return f.createPrefixUnaryExpression(
              ts.SyntaxKind.ExclamationToken,
              call(member(id('Object'), 'is'), [before, fields.get(field)!.storage.live])
            );
          });
          const condition = changed.reduce<ts.Expression>(
            (left, right) => f.createBinaryExpression(left, ts.SyntaxKind.BarBarToken, right),
            changed.shift()!
          );
          return [f.createIfStatement(condition, block([host.notify()]))];
        }
        reject(
          'host-lowering',
          stmt.source,
          `Local TypeScript backend has no ${stmt.kind} realization.`
        );
      },
      ...(extensions.task ? { task: extensions.task } : {}),
    }).nodes;
  };
  const declarations: ts.Statement[] = [];
  for (const fn of functions.values()) {
    if (fn.phase === 'action' || fn.phase === 'task' || trivialPureValue(fn)) continue;
    const scope = names.scope(),
      environment = new Map<string, ts.Expression>(),
      helperParts = new Map<string, ts.Expression>(),
      locals = new Map<string, string>();
    const parameters = captured(fn.binding.id).map((binding) => {
      const name = scope.take(binding.name);
      environment.set(binding.id, id(name));
      return param(name, typeOf(binding.type));
    });
    for (const claim of fnParts(fn.binding.id)) {
      const name = scope.take(claim.partName);
      helperParts.set(claim.family.family.id, id(name));
      parameters.push(
        param(
          name,
          f.createTypeReferenceNode(anatomySupport('PartParticipant', true), [
            f.createTypeReferenceNode(claim.family.table),
            textType(claim.role),
          ])
        )
      );
    }
    for (const binding of fn.params) {
      const name = scope.take(binding.name);
      locals.set(binding.id, name);
      parameters.push(param(name, typeOf(binding.type)));
    }
    declarations.push(
      withOrigin(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(fn.binding.id)!,
          undefined,
          parameters,
          typeOf(fn.binding.type),
          block(
            statements(fn.body, environment, locals, scope, new Map(), undefined, {}, helperParts)
          )
        ),
        fn.binding.source,
        fn.binding.name
      )
    );
  }
  const body: ts.Statement[] = [...anatomySetup, ...contextReads];
  // Vue setup precedes the render closure. Initializers capture one ordered
  // read here, while every render still validates the current inputs.
  if (
    !liveHostInputs &&
    !admitsInputs &&
    (!captureInRender || ir.fields.some(({ init }) => info.behaviors.get(init)!.readsInputs))
  )
    body.push(...inputs);
  const initial = liveHostInputs ? names.take('$initialInputs') : '';
  const reader =
    joined || (publicOwner?.observe && inputObservers.length)
      ? id(names.take('$readInputs'))
      : undefined;
  if (publicOwner) {
    const prevParam = hasFallback
      ? f.createParameterDeclaration(
          undefined,
          undefined,
          prevInput!.text,
          f.createToken(ts.SyntaxKind.QuestionToken),
          f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
        )
      : undefined;
    const read = hasFallback
      ? f.createArrowFunction(
          undefined,
          undefined,
          host.inputAbsence === 'own-property'
            ? [param('_', f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)), prevParam!]
            : [prevParam!],
          undefined,
          undefined,
          ownerInputs(inputReads)
        )
      : arrow(ownerInputs(inputReads));
    const admitted = admitsInputs
      ? publicOwner.admit(
          read,
          fixed.length
            ? fixedInputCheck(
                fixed,
                host.inputAbsence === 'own-property' ? publicName : localName,
                support('HostValueError')
              )
            : undefined,
          hasFallback
        )
      : undefined;
    if (published) body.push(variable(published, admitted ?? ownerInputs(inputPlaces)));
    let base: ts.Identifier | undefined;
    if (reader) {
      // Only the watch samples an observed Context value: owner reads stay
      // lazy, and a rejected fixed candidate does not delay it.
      base = watching.length ? id(names.take('$accepted')) : undefined;
      if (base) body.push(variable(base, admitted ?? read));
      body.push(
        variable(
          reader,
          base
            ? arrow(
                f.createObjectLiteralExpression([f.createSpreadAssignment(call(base)), ...watching])
              )
            : (admitted ?? read)
        )
      );
      if (!joined) body.push(...publicOwner.initialize(reader, base ?? reader));
    } else {
      // Context providers can change independently of a rejected React prop candidate.
      const snapshot =
        published && admitted && sources.length
          ? f.createObjectLiteralExpression([f.createSpreadAssignment(published), ...sources])
          : (published ?? ownerInputs(inputPlaces));
      body.push(...publicOwner.initialize(snapshot, admitted ?? read));
    }
    if (liveHostInputs)
      body.push(
        variable(
          initial,
          call(
            (!joined && !host.reactiveInputSync ? base : undefined) ??
              reader ??
              member(publicOwner.expression, 'read')
          )
        )
      );
    if (liveHostInputs || admitted) {
      for (const input of ir.props) {
        live.set(input.id, member(published ?? id(initial), input.name));
        rendered.set(input.id, member(published ?? id(renderInputs), input.name));
      }
    }
  }
  for (const field of fields.values())
    body.push(
      ...withOriginAll(
        field.storage.initialize(
          checkFieldWrite(field.field.binding.id, invoke(field.field.init, [], live))
        ),
        field.field.binding.source,
        field.field.binding.name
      )
    );
  // Initializers above see only preceding fields. Once they have run, replace
  // co-published places with members of the middle end's atomic storage cells.
  const cells = new Map<string, { storage: LocalStorage; keys: readonly string[] }>();
  let inputKey = '$inputs';
  while (joined?.includes(inputKey)) inputKey += '_';
  const record = (
    keys: readonly string[],
    value: (key: string) => ts.Expression,
    inputs?: ts.Expression
  ) =>
    call(member(id('Object'), 'freeze'), [
      f.createObjectLiteralExpression([
        ...(inputs ? [property(inputKey, inputs)] : []),
        ...keys.map((key) => property(key, value(key))),
      ]),
    ]);
  if (isPublicModule)
    for (const keys of info.publicationCells) {
      const inputs = keys === joined ? id(initial) : undefined;
      const type = f.createTypeLiteralNode([
        ...(inputs ? [readonlyField(inputKey, f.createTypeQueryNode(inputs))] : []),
        ...keys.map((key) => readonlyField(key, typeOf(fields.get(key)!.field.binding.type))),
      ]);
      const storage = host.storage(names.take('stateCell'), type, true, 'stateCell');
      body.push(...storage.initialize(record(keys, (key) => live.get(key)!, inputs)));
      const cell = { storage, keys };
      for (const key of keys) {
        cells.set(key, cell);
        live.set(key, member(storage.live, key));
        rendered.set(key, member(storage.rendered, key));
      }
    }
  const publish = (keys: readonly string[], values: ReadonlyMap<string, ts.Expression>) => {
    const writes: ts.Statement[] = [],
      pending = new Set(keys);
    for (const field of pending) {
      const cell = cells.get(field);
      if (!cell) writes.push(...fields.get(field)!.storage.write(values.get(field)!));
      else {
        const next = record(
          cell.keys,
          (key) => (pending.has(key) ? values.get(key)! : live.get(key)!),
          cell.keys === joined ? member(cell.storage.live, inputKey) : undefined
        );
        writes.push(...cell.storage.write(next));
        for (const key of cell.keys) pending.delete(key);
      }
    }
    return writes;
  };
  for (const fn of functions.values()) {
    if (fn.phase !== 'action' || isPublicModule) continue;
    const scope = names.scope(),
      previous = new Map<string, ts.Expression>(),
      captures: ts.Statement[] = [],
      locals = new Map<string, string>();
    if (host.notify)
      for (const field of info.behaviors.get(fn.binding.id)!.writes) {
        const name = scope.take('before');
        captures.push(variable(name, fields.get(field)!.storage.live));
        previous.set(field, id(name));
      }
    body.push(
      withOrigin(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(fn.binding.id)!,
          undefined,
          [],
          typeOf(fn.binding.type),
          block([...captures, ...statements(fn.body, live, locals, scope, previous)])
        ),
        fn.binding.source,
        fn.binding.name
      )
    );
  }
  let lifecycle: NativeLifecycle | undefined;
  const read = (fn: string, environment = rendered) => invoke(fn, [], environment);
  const accepted = new Map([...live, ...logicalContexts]);
  if (!publicOwner && host.inputAbsence === 'defined-value')
    for (const [key, value] of inputReads) accepted.set(key, value);
  const actions = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/actions', name, name, typeOnly));
  const triggerRoute = hasTrigger ? id(names.take('$triggerRoute')) : undefined;
  const triggerChild = [...viewNodes(ir.view)].some(
    (node) =>
      node.kind === 'child' &&
      childBodies.get(node.component)?.capabilities.some((cap) => cap.kind === 'trigger')
  );
  const triggerLeaf = !triggerChild;
  const hasTriggerChild = hasTrigger && triggerChild;
  let focusTarget: ts.Identifier | undefined;
  let focusRovingProvider: ts.Identifier | undefined;
  let focusRovingMember: ts.Identifier | undefined;
  if (triggerRoute)
    body.push(
      host.stable(
        triggerRoute.text,
        f.createNewExpression(
          id(imports.add('@proto.ui/compiler/support/traits', 'TriggerRoute')),
          undefined,
          []
        )
      )
    );
  let publicHandle: LocalPublicHandle | undefined,
    publicAppearance: ts.Expression | undefined,
    presenceGate: ts.Expression | undefined;
  const nativeCap = ir.capabilities.find(isNativeControl);
  const resetCmd = capabilityOf(ir.capabilities, 'file-picker')?.meta?.reset;
  const nativeRealization = nativeCap ? unit.description.realizations[nativeCap.kind] : undefined;
  const nativeControlTag =
    nativeCap && nativeRealization && nativeRealization.role !== 'unsupported'
      ? nativeCap.mode === 'multiline' && nativeRealization.multiline
        ? nativeRealization.multiline
        : nativeRealization.tag
      : undefined;
  const nativeInputType =
    nativeCap && nativeRealization && nativeRealization.role !== 'unsupported'
      ? nativeRealization.inputType
      : undefined;
  const viewGroups: ts.Statement[] = [],
    retire: ts.Statement[] = [],
    signal = names.take('$signal'),
    root = names.take('_root');
  const overlay = capabilityOf(ir.capabilities, 'overlay');
  let overlayOpen: (() => ts.Expression) | undefined;
  let overlayWrap: ((view: ts.Expression) => ts.Expression) | undefined;
  const accessible = capabilityOf(ir.capabilities, 'accessible'),
    label = capabilityOf(ir.capabilities, 'control-label');
  const partRelationsName =
    accessible && (accessible.meta?.parts?.length || accessible.meta?.relations?.length)
      ? names.take('$partRelations')
      : undefined;
  // Root eligibility joins the element and its accessible state, as one press guard.
  const rootDisabled = [
    ir.view.kind === 'element' ? ir.view.disabled : undefined,
    capInputFn(accessible, 'disabled'),
  ].filter((fn) => fn !== undefined);
  if (publicOwner) {
    const owner = publicOwner.expression,
      readOwner = () => call(member(owner, 'read')),
      exported = [f.createModifier(ts.SyntaxKind.ExportKeyword)],
      handleMembers: ts.TypeElement[] = [],
      properties: ts.ObjectLiteralElementLike[] = [],
      snapshot = accepted;
    if (scroll && scrollGeometryName) {
      if (!host.geometryEffects)
        reject(
          'host-lowering',
          scroll.source,
          `${unit.description.name} host binding has no geometry view effects for scroll.`,
          [ir.id]
        );
      body.push(
        host.stable(
          scrollGeometryName,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
            undefined,
            []
          )
        )
      );
    }
    if (windowCap && windowName) {
      if (!host.viewCommit?.refresh)
        reject(
          'host-lowering',
          windowCap.source,
          `${unit.description.name} host binding has no view refresh for window.`,
          [ir.id]
        );
      const refresh = host.viewCommit.refresh();
      body.push(
        host.stable(
          windowName,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/viewport', 'WindowCoordinator')),
            undefined,
            []
          )
        ),
        ...refresh.setup
      );
      windowRefresh = refresh;
    }
    if (focus) {
      focusTarget = id(names.take('$focusTarget'));
      body.push(
        host.stable(
          focusTarget.text,
          call(id(imports.add('@proto.ui/compiler/support/traits', 'createFocusTarget')))
        )
      );
    }
    if (focusRovingCap) {
      focusRovingProvider = id(names.take('$focusRoving'));
      body.push(
        host.stable(
          focusRovingProvider.text,
          call(
            id(
              imports.add(
                '@proto.ui/compiler/support/focus-roving',
                'createRegisteredFocusRovingProvider'
              )
            )
          )
        )
      );
    }
    if (focus?.inputs.some((input) => input.name === 'selected' || input.name === 'active')) {
      focusRovingMember = id(names.take('$focusRovingMember'));
      body.push(
        host.stable(
          focusRovingMember.text,
          call(
            id(imports.add('@proto.ui/compiler/support/focus-roving', 'createFocusRovingMember'))
          )
        )
      );
    }
    const preferences = capabilityOf(ir.capabilities, 'preferences');
    const preferenceItems = preferences?.meta?.items?.map((item) => item.key) ?? [];
    const preferenceObserver = preferences?.meta?.publish
      ? id(names.take('$preferences'))
      : undefined;
    if (preferences?.meta?.publish && preferenceObserver && preferenceItems.length) {
      body.push(
        host.stable(
          preferenceObserver.text,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/preferences', 'PreferenceObserver')),
            undefined,
            [
              f.createArrayLiteralExpression(
                preferenceItems.map((key) => f.createStringLiteral(key))
              ),
            ]
          )
        )
      );
      const source = reservedProps.get('preferenceSource');
      if (source)
        body.push(
          ...host.sync([source], arrow(call(member(preferenceObserver, 'update'), [source])))
        );
    }
    for (const input of ir.props) snapshot.set(input.id, member(id(current), input.name));
    // A provider whose value reads committed state notifies once per commit, after every
    // field of it is visible and before observers run.
    const announce = (keys: readonly string[], scope: NameAllocator) => {
      const hook = host.publishProvider;
      const watched = hook
        ? keys.flatMap((key) =>
            providerReads.some((reads) => reads.has(key)) ? [[key, scope.take('provided')]] : []
          )
        : [];
      return {
        capture: watched.map(([key, name]) => variable(name!, live.get(key!)!)),
        notify: (committed: readonly string[]): ts.Statement[] => {
          const changed = new Map<string, ts.Expression>(),
            nodes: ts.Statement[] = [];
          for (const [key, name] of watched) {
            if (!committed.includes(key!)) continue;
            const flag = scope.take('changed');
            const type = fields.get(key!)!.field.binding.type;
            nodes.push(
              variable(
                flag,
                f.createLogicalNot(lowerEquality(data, type, id(name!), live.get(key!)!, true))
              )
            );
            changed.set(key!, id(flag));
          }
          providerReads.forEach((reads, index) => {
            const hit = [...changed].flatMap(([key, flag]) => (reads.has(key) ? [flag] : []));
            if (hit.length)
              nodes.push(
                f.createIfStatement(
                  hit.reduce((left, right) => f.createLogicalOr(left, right)),
                  hook!(index)
                )
              );
          });
          return nodes;
        },
      };
    };
    // Capture watched values, publish, then reserve every changed observer
    // before effect delivery can reenter.
    const observeChanges = (
      observed: readonly ChangeObserver[],
      before: Environment,
      after: Environment,
      commit: readonly ts.Statement[],
      scope: NameAllocator
    ) => {
      const nodes: ts.Statement[] = [];
      const reserve = lowerObserverDiff(observed, (key) => {
        const previous = scope.take('previous');
        const watchedFn = functions.get(key)!;
        nodes.push(
          withOrigin(
            variable(previous, invoke(key, [], before)),
            watchedFn.binding.source,
            watchedFn.binding.name
          )
        );
        return () => {
          const changed = scope.take('changed');
          const same = lowerEquality(
            data,
            watchedFn.binding.type,
            id(previous),
            invoke(key, [], after),
            true
          );
          nodes.push(
            withOrigin(
              variable(changed, f.createLogicalNot(same)),
              watchedFn.binding.source,
              watchedFn.binding.name
            )
          );
          return id(changed);
        };
      });
      nodes.push(...commit);
      reserve((fn, changed, observer) =>
        nodes.push(
          withOrigin(
            f.createIfStatement(
              changed,
              withOrigin(
                exprStmt(call(actions('observeCallback'), [invoke(fn, [], live)])),
                observer.source,
                functions.get(fn)?.binding.name
              )
            ),
            observer.source,
            functions.get(fn)?.binding.name
          )
        )
      );
      return nodes;
    };
    // Input acceptance is one owner dispatch: observers compare the accepted
    // record with its predecessor around the controlled local commit.
    const publication = (
      before: ts.Expression,
      after: ts.Expression,
      commit: readonly ts.Statement[],
      fieldsBefore?: (key: string) => ts.Expression | undefined,
      fieldsAfter?: (key: string) => ts.Expression | undefined
    ) => {
      const environment = (
        record: ts.Expression,
        field?: (key: string) => ts.Expression | undefined
      ) => {
        const values = new Map(live);
        for (const input of ir.props) values.set(input.id, member(record, input.name));
        for (const [key, name] of observedContexts) values.set(key, member(record, name));
        for (const key of fields.keys()) values.set(key, field?.(key) ?? live.get(key)!);
        return values;
      };
      return withOrigin(
        call(actions('observeCallback'), [
          call(actions('dispatchAction'), [
            owner,
            arrow(
              block(
                observeChanges(
                  inputObservers,
                  environment(before, fieldsBefore),
                  environment(after, fieldsAfter),
                  commit,
                  names.scope()
                )
              )
            ),
          ]),
        ]),
        inputObservers[0]?.source ?? ir.source
      );
    };
    if (reader) {
      const storage = joined ? cells.get(joined[0]!)!.storage : undefined;
      const after = id(names.take('$after')),
        prior = storage ? undefined : id(names.take('$before'));
      const before = storage ? member(storage.live, inputKey) : prior!;
      let commit: readonly ts.Statement[] = [];
      if (storage) {
        body.push(...publicOwner.initialize(before, arrow(before)));
        commit = storage.write(
          record(
            joined!,
            (key) => {
              const props = dynamic.get(key);
              const local = live.get(key)!;
              if (!props) return local;
              const type = fields.get(key)!.field.binding.type;
              return controlledValue(props, before, after, local, (a, b) =>
                lowerEquality(data, type, a, b, true)
              );
            },
            after
          )
        );
      } else if (dynamic.size) {
        const scope = names.scope();
        const keys = [...dynamic.keys()];
        const provided = announce(keys, scope);
        commit = [
          ...provided.capture,
          ...keys.flatMap((key) => {
            const props = dynamic.get(key)!;
            const local = live.get(key)!;
            const type = fields.get(key)!.field.binding.type;
            return fields.get(key)!.storage.write(
              checkFieldWrite(
                key,
                controlledValue(props, before, after, local, (a, b) =>
                  lowerEquality(data, type, a, b, true)
                )
              )
            );
          }),
          ...provided.notify(keys),
        ];
      }
      body.push(
        ...publicOwner.observe!(
          reader,
          functionArrow(
            [param(after.text), ...(prior ? [param(prior.text)] : [])],
            publication(before, after, commit)
          )
        )
      );
    } else if (inputObservers.length) {
      if (!publicOwner.published) throw new TypeError('Host cannot observe input publication.');
      const before = id(names.take('$before')),
        after = id(names.take('$after'));
      const watched = [
        ...ir.props.map((input) => [input.id, input.name] as const),
        ...observedContexts,
      ].filter(([key]) => info.observers.inputDependencies.includes(key));
      body.push(
        publicOwner.published(
          f.createObjectLiteralExpression(
            watched.map(([key, name]) => property(name, live.get(key)!)),
            true
          ),
          functionArrow(
            [param(before.text), param(after.text)],
            publication(
              before,
              after,
              [],
              (key) => fields.get(key)!.storage.previous,
              (key) => (dynamic.has(key) ? fields.get(key)!.storage.rendered : undefined)
            )
          ),
          watched.map(([key]) => {
            const value = live.get(key)!;
            const input = ir.props.find((item) => item.id === key);
            const type = input && lookupDataType(ir.types, input.type);
            if (type?.kind !== 'presence') return value;
            // Present unit and omission both have an undefined payload.
            return type.value === 'unit'
              ? member(value, 'kind')
              : f.createConditionalExpression(
                  f.createStrictEquality(member(value, 'kind'), f.createStringLiteral('present')),
                  undefined,
                  member(value, 'value'),
                  undefined,
                  id('undefined')
                );
          })
        )
      );
    } else if (dynamic.size && !published) {
      // Without a selecting cell, each write of a controlled input publishes its present
      // value into the local, whether or not it changed.
      if (!publicOwner.publishInput)
        reject('host-lowering', ir.source, 'This host does not publish controlled inputs.');
      for (const [key, inputs] of dynamic)
        for (const name of inputs) {
          const scope = names.scope(),
            after = id(scope.take('$after')),
            value = member(after, name);
          const provided = announce([key], scope);
          const commit = arrow(
            block([
              f.createIfStatement(
                f.createStrictEquality(member(value, 'kind'), f.createStringLiteral('present')),
                block([
                  ...provided.capture,
                  ...fields.get(key)!.storage.write(checkFieldWrite(key, member(value, 'value'))),
                  ...provided.notify([key]),
                ])
              ),
            ])
          );
          publicOwner.publishInput(
            name,
            arrow(
              block([
                f.createIfStatement(
                  f.createLogicalNot(call(member(owner, 'active'))),
                  f.createReturnStatement()
                ),
                variable(after.text, call(member(owner, 'read'))),
                exprStmt(
                  withOrigin(
                    call(actions('observeCallback'), [
                      call(actions('dispatchAction'), [owner, commit]),
                    ]),
                    fields.get(key)?.field.binding.source ?? ir.source
                  )
                ),
              ])
            )
          );
        }
    }
    let nativeControlVar: ts.Identifier | undefined;
    let updateNativeControl: ts.Identifier | undefined;
    const nativeInputFields = new Set<string>();
    const nativeInputsObject = (environment: Environment) =>
      f.createObjectLiteralExpression(
        nativeCap!.inputs.map((input) => property(input.name, read(input.fn, environment)))
      );
    if (nativeCap) {
      const sync = host.sync;
      if (!sync)
        reject(
          'host-lowering',
          nativeCap.source,
          `${unit.description.name} host binding has no sync realization for ${nativeCap.kind}.`,
          [ir.id]
        );
      if (
        !nativeRealization ||
        nativeRealization.role === 'unsupported' ||
        !nativeRealization.factory ||
        !nativeRealization.tag ||
        (nativeCap.mode === 'multiline' && !nativeRealization.multiline)
      )
        reject(
          'host-lowering',
          nativeCap.source,
          `${unit.description.name} has no native control realization for ${nativeCap.kind}.`,
          [ir.id]
        );
      nativeControlVar = id(names.take('$nativeControl'));
      const nativeFactory = id(
        imports.add('@proto.ui/compiler/support/native-controls', nativeRealization.factory)
      );
      const dynamicSync = host.reactiveInputSync === true;
      const readsInputs = nativeCap.inputs.some(
        (input) => info.behaviors.get(input.fn)!.readsInputs
      );
      const dependencies = dynamicSync
        ? readsInputs
          ? [
              call(member(owner, 'read')),
              ...ir.consumes
                .filter((ctx) =>
                  nativeCap.inputs.some((input) =>
                    info.behaviors.get(input.fn)!.reads.has(ctx.binding.id)
                  )
                )
                .map((ctx) => rendered.get(ctx.binding.id)!),
            ]
          : []
        : nativeCap.inputs
            .filter((input) => info.behaviors.get(input.fn)!.readsInputs)
            .map((input) => read(input.fn, rendered));
      const syncBody = dynamicSync
        ? [
            ...(readsInputs ? [variable(current, call(member(owner, 'read')))] : []),
            exprStmt(call(member(nativeControlVar, 'update'), [nativeInputsObject(snapshot)])),
          ]
        : [exprStmt(call(member(nativeControlVar, 'update'), [nativeInputsObject(rendered)]))];
      body.push(
        host.stable(
          nativeControlVar.text,
          call(nativeFactory, nativeRealization.containEvents ? [f.createTrue()] : [])
        ),
        ...sync(dependencies, arrow(block(syncBody)))
      );
      for (const input of nativeCap.inputs)
        for (const dep of info.behaviors.get(input.fn)!.reads)
          if (info.writtenFields.has(dep)) nativeInputFields.add(dep);
      if (nativeInputFields.size) {
        const updateName = names.take('$updateNativeControl');
        updateNativeControl = id(updateName);
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            updateName,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...(readsInputs ? [variable(current, call(member(owner, 'read')))] : []),
              exprStmt(call(member(nativeControlVar, 'update'), [nativeInputsObject(snapshot)])),
            ])
          )
        );
      }
    }
    const syncNativeControl = (keys: readonly string[]): readonly ts.Statement[] =>
      updateNativeControl && keys.some((key) => nativeInputFields.has(key))
        ? [exprStmt(call(updateNativeControl))]
        : [];
    const presenceCap = capabilityOf(ir.capabilities, 'presence');
    const geometryCap = capabilityOf(ir.capabilities, 'geometry');
    const hitParticipationCap = capabilityOf(ir.capabilities, 'hitParticipation');
    const positioningCap = capabilityOf(ir.capabilities, 'positioning');
    const focusScopeCap = capabilityOf(ir.capabilities, 'focusScope');
    const boundaryCap = capabilityOf(ir.capabilities, 'boundary');
    const viewInputsCap = positioningCap ?? focusScopeCap;
    const compositeOverlay = Boolean(
      overlay && (presenceCap || positioningCap || focusScopeCap || boundaryCap)
    );
    const axisCap = capabilityOf(ir.capabilities, 'axis');
    let publishView: ts.Identifier | undefined;
    let publishHitParticipation: ts.Identifier | undefined;
    let attachGeometry: ((root: string, signal: string) => readonly ts.Statement[]) | undefined;
    let commitGeometry: (() => readonly ts.Statement[]) | undefined;
    let attachHitParticipation:
      | ((root: string, signal: string) => readonly ts.Statement[])
      | undefined;
    let commitHitParticipation: (() => readonly ts.Statement[]) | undefined;
    let attachPresence: ((root: string, signal: string) => readonly ts.Statement[]) | undefined;
    let commitPresence: (() => readonly ts.Statement[]) | undefined;
    let attachViewInputs: ((root: string, signal: string) => readonly ts.Statement[]) | undefined;
    let commitViewInputs: (() => readonly ts.Statement[]) | undefined;
    let attachAxis: ((root: string, signal: string) => readonly ts.Statement[]) | undefined;
    let commitAxis: (() => readonly ts.Statement[]) | undefined;
    let presenceGeometry: ts.Identifier | undefined;
    if (presenceCap && !compositeOverlay) {
      const viewCommit = host.viewCommit;
      if (!viewCommit?.refresh)
        reject(
          'host-lowering',
          presenceCap.source,
          `${unit.description.name} host binding has no view-commit refresh realization for presence.`,
          [ir.id]
        );
      const refresh = viewCommit.refresh();
      const combinedGeometry = geometryCap !== undefined;
      const geometryName = names.take('$geometry');
      const geometry = id(geometryName);
      presenceGeometry = geometry;
      const presenceName = names.take('$presence');
      const presence = id(presenceName);
      const viewGeometry = id(
        imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')
      );
      const structuralPresence = id(
        imports.add('@proto.ui/compiler/support/structural-presence', 'StructuralPresence')
      );
      body.push(
        host.stable(
          geometryName,
          f.createNewExpression(
            viewGeometry,
            undefined,
            combinedGeometry && geometryCap.mode ? [f.createStringLiteral(geometryCap.mode)] : []
          )
        ),
        host.stable(presenceName, f.createNewExpression(structuralPresence, undefined, [])),
        ...refresh.setup
      );
      const presenceReadsInputs = presenceCap.inputs.some(
        (input) => info.behaviors.get(input.fn)!.readsInputs
      );
      const presenceValues = (environment: Environment) =>
        presenceCap.inputs.map((input) => read(input.fn, environment));
      const publishInputsStmt = (environment: Environment) =>
        exprStmt(call(member(geometry, 'publishInputs'), presenceValues(environment)));
      if (info.writtenFields.size > 0 && !combinedGeometry) {
        publishView = id(names.take('$publishView'));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publishView,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...(presenceReadsInputs ? [variable(current, readOwner())] : []),
              publishInputsStmt(snapshot),
            ])
          )
        );
      }
      attachPresence = (rootName, signalName) => {
        const readOptions = block([
          ...(presenceReadsInputs ? [variable(current, readOwner())] : []),
          f.createReturnStatement(
            f.createObjectLiteralExpression(
              presenceCap.inputs.map((input) => property(input.name, read(input.fn, snapshot)))
            )
          ),
        ]);
        let reportSample: ts.Expression = id('undefined');
        if (presenceCap.callback) {
          const callbackFn = functions.get(presenceCap.callback)!;
          const callbackId = id(fnNames.get(presenceCap.callback)!);
          if (callbackFn.params.length === 0) {
            reportSample = arrow(
              block([exprStmt(call(actions('observeNativeAction'), [call(callbackId)]))])
            );
          } else {
            const sampleParam = names.scope().take('$sample');
            reportSample = functionArrow(
              [param(sampleParam)],
              block([
                exprStmt(
                  call(actions('observeNativeAction'), [call(callbackId, [id(sampleParam)])])
                ),
              ])
            );
          }
        }
        const attach = exprStmt(
          call(member(presence, 'attach'), [
            geometry,
            id(signalName),
            f.createStringLiteral(presenceCap.mode ?? ''),
            arrow(readOptions),
            refresh.trigger,
            reportSample,
          ])
        );
        if (combinedGeometry) return [attach];
        return [
          exprStmt(
            call(member(geometry, 'attach'), [id(rootName), id(signalName), id('undefined')])
          ),
          ...(presenceReadsInputs ? [variable(current, readOwner())] : []),
          publishInputsStmt(snapshot),
          attach,
        ];
      };
      if (!combinedGeometry) {
        commitPresence = () => {
          const revisionName = names.take('$revision');
          return viewCommit.commit(
            [publishInputsStmt(rendered)],
            [exprStmt(call(member(geometry, 'commit'), [id(revisionName)]))],
            {
              name: revisionName,
              render: () => call(member(geometry, 'revisionFor'), presenceValues(rendered)),
            },
            [publishInputsStmt(live)]
          );
        };
      }
      const presentInput = presenceCap.inputs.find((input) => input.name === 'present')!;
      presenceGate = call(member(presence, 'keepsContent'), [read(presentInput.fn, rendered)]);
    }
    if (geometryCap) {
      if (!host.viewCommit)
        reject(
          'host-lowering',
          geometryCap.source,
          `${unit.description.name} host binding has no view-commit realization for geometry.`,
          [ir.id]
        );
      const viewCommit = host.viewCommit;
      let geometry: ts.Identifier;
      if (presenceGeometry) geometry = presenceGeometry;
      else {
        const geometryName = names.take('$geometry');
        geometry = id(geometryName);
        body.push(
          host.stable(
            geometryName,
            f.createNewExpression(
              id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
              undefined,
              geometryCap.mode ? [f.createStringLiteral(geometryCap.mode)] : []
            )
          )
        );
      }
      const geometryInputs = ['revision', 'request'].flatMap((name) => {
        const input = geometryCap.inputs.find((item) => item.name === name);
        return input ? [input] : [];
      });
      const geometryValues = (environment: Environment) =>
        geometryInputs.map((input) => read(input.fn, environment));
      const geometryReadsInputs = geometryInputs.some(
        (input) => info.behaviors.get(input.fn)!.readsInputs
      );
      if (info.writtenFields.size > 0) {
        publishView = id(names.take('$publishView'));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publishView,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...(geometryReadsInputs ? [variable(current, readOwner())] : []),
              exprStmt(call(member(geometry, 'publish'), geometryValues(snapshot))),
            ])
          )
        );
      }
      attachGeometry = (rootName, signalName) => {
        let reportSample: ts.Expression = id('undefined');
        if (geometryCap.callback) {
          const callbackFn = functions.get(geometryCap.callback)!;
          const callbackId = id(fnNames.get(geometryCap.callback)!);
          if (callbackFn.params.length === 0) {
            reportSample = arrow(
              block([exprStmt(call(actions('observeNativeAction'), [call(callbackId)]))])
            );
          } else {
            const sampleParam = names.scope().take('$sample');
            reportSample = functionArrow(
              [param(sampleParam)],
              block([
                exprStmt(
                  call(actions('observeNativeAction'), [call(callbackId, [id(sampleParam)])])
                ),
              ])
            );
          }
        }
        return [
          exprStmt(call(member(geometry, 'attach'), [id(rootName), id(signalName), reportSample])),
          ...(geometryReadsInputs ? [variable(current, readOwner())] : []),
          exprStmt(call(member(geometry, 'publish'), geometryValues(snapshot))),
        ];
      };
      commitGeometry = () => {
        const revisionName = names.take('$revision');
        return viewCommit.commit(
          [exprStmt(call(member(geometry, 'publish'), geometryValues(rendered)))],
          [exprStmt(call(member(geometry, 'commit'), [id(revisionName)]))],
          {
            name: revisionName,
            render: () => geometryValues(rendered)[0]!,
          },
          [exprStmt(call(member(geometry, 'publish'), geometryValues(live)))]
        );
      };
    }
    if (viewInputsCap && !compositeOverlay) {
      if (!host.viewCommit)
        reject(
          'host-lowering',
          viewInputsCap.source,
          `${unit.description.name} host binding has no view-commit realization for ${viewInputsCap.kind}.`,
          [ir.id]
        );
      const viewCommit = host.viewCommit;
      const geometryName = names.take('$geometry');
      const geometry = id(geometryName);
      const geometryClass = id(
        imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')
      );
      body.push(host.stable(geometryName, f.createNewExpression(geometryClass, undefined, [])));
      const viewInputs = viewInputsCap.inputs;
      const viewInputsValues = (environment: Environment) =>
        viewInputs.map((input) => read(input.fn, environment));
      const viewInputsRead = viewInputs.some((input) => info.behaviors.get(input.fn)!.readsInputs);
      if (info.writtenFields.size > 0) {
        publishView = id(names.take('$publishView'));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publishView,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...(viewInputsRead ? [variable(current, readOwner())] : []),
              exprStmt(call(member(geometry, 'publishInputs'), viewInputsValues(snapshot))),
            ])
          )
        );
      }
      attachViewInputs = (rootName, signalName) => [
        exprStmt(call(member(geometry, 'attach'), [id(rootName), id(signalName), id('undefined')])),
        ...(viewInputsRead ? [variable(current, readOwner())] : []),
        exprStmt(call(member(geometry, 'publishInputs'), viewInputsValues(snapshot))),
      ];
      commitViewInputs = () => {
        const revisionName = names.take('$revision');
        return viewCommit.commit(
          [exprStmt(call(member(geometry, 'publishInputs'), viewInputsValues(rendered)))],
          [exprStmt(call(member(geometry, 'commit'), [id(revisionName)]))],
          {
            name: revisionName,
            render: () => call(member(geometry, 'revisionFor'), viewInputsValues(rendered)),
          },
          [exprStmt(call(member(geometry, 'publishInputs'), viewInputsValues(live)))]
        );
      };
    }
    if (hitParticipationCap) {
      if (!host.viewCommit)
        reject(
          'host-lowering',
          hitParticipationCap.source,
          `${unit.description.name} host binding has no view-commit realization for hitParticipation.`,
          [ir.id]
        );
      const viewCommit = host.viewCommit;
      const hitName = names.take('$hit');
      const hitTarget = id(hitName);
      const hitClass = id(
        imports.add('@proto.ui/compiler/support/hit-participation', 'HitParticipationTarget')
      );
      body.push(host.stable(hitName, f.createNewExpression(hitClass, undefined, [])));
      const modeInput = hitParticipationCap.inputs.find((input) => input.name === 'mode')!;
      const hitReads = info.behaviors.get(modeInput.fn)!.readsInputs;
      if (info.writtenFields.size > 0) {
        publishHitParticipation = id(names.take('$publishHit'));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publishHitParticipation,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...(hitReads ? [variable(current, readOwner())] : []),
              exprStmt(call(member(hitTarget, 'sync'), [read(modeInput.fn, snapshot)])),
            ])
          )
        );
      }
      attachHitParticipation = (rootName, signalName) => [
        exprStmt(call(member(hitTarget, 'attach'), [id(rootName), id(signalName)])),
        ...(hitReads ? [variable(current, readOwner())] : []),
        exprStmt(call(member(hitTarget, 'sync'), [read(modeInput.fn, snapshot)])),
      ];
      commitHitParticipation = () =>
        viewCommit.commit(
          [],
          [exprStmt(call(member(hitTarget, 'sync'), [read(modeInput.fn, rendered)]))],
          undefined,
          [exprStmt(call(member(hitTarget, 'sync'), [read(modeInput.fn, live)]))]
        );
    }
    if (axisCap) {
      if (!host.viewCommit)
        reject(
          'host-lowering',
          axisCap.source,
          `${unit.description.name} host binding has no view-commit realization for axis.`,
          [ir.id]
        );
      const viewCommit = host.viewCommit;
      const geometryName = names.take('$geometry');
      const geometry = id(geometryName);
      const geometryClass = id(
        imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')
      );
      body.push(host.stable(geometryName, f.createNewExpression(geometryClass, undefined, [])));
      const axisValues = (environment: Environment) =>
        axisCap.inputs.map((input) => read(input.fn, environment));
      const axisReadsInputs = axisCap.inputs.some(
        (input) => info.behaviors.get(input.fn)!.readsInputs
      );
      if (info.writtenFields.size > 0) {
        publishView = id(names.take('$publishView'));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publishView,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...(axisReadsInputs ? [variable(current, readOwner())] : []),
              exprStmt(call(member(geometry, 'publishInputs'), axisValues(snapshot))),
            ])
          )
        );
      }
      attachAxis = (rootName, signalName) => {
        let reportSample: ts.Expression = id('undefined');
        if (axisCap.callback) {
          const callbackFn = functions.get(axisCap.callback)!;
          const callbackId = id(fnNames.get(axisCap.callback)!);
          if (callbackFn.params.length === 0) {
            reportSample = arrow(
              block([exprStmt(call(actions('observeNativeAction'), [call(callbackId)]))])
            );
          } else {
            const sampleParam = names.scope().take('$sample');
            reportSample = functionArrow(
              [param(sampleParam)],
              block([
                exprStmt(
                  call(actions('observeNativeAction'), [call(callbackId, [id(sampleParam)])])
                ),
              ])
            );
          }
        }
        const axisOptionEntries = axisCap.inputs
          .filter((input) => input.name === 'reverse' || input.name === 'disabled')
          .map((input) => property(input.name, read(input.fn, snapshot)));
        const readAxisOptions = arrow(
          block([
            ...(axisReadsInputs ? [variable(current, readOwner())] : []),
            f.createReturnStatement(f.createObjectLiteralExpression(axisOptionEntries)),
          ])
        );
        return [
          exprStmt(
            call(member(geometry, 'attach'), [id(rootName), id(signalName), id('undefined')])
          ),
          ...(axisReadsInputs ? [variable(current, readOwner())] : []),
          exprStmt(call(member(geometry, 'publishInputs'), axisValues(snapshot))),
          exprStmt(
            call(id(imports.add('@proto.ui/compiler/support/axis-gesture', 'bindAxis')), [
              geometry,
              id(rootName),
              id(signalName),
              f.createStringLiteral(axisCap.mode ?? ''),
              readAxisOptions,
              reportSample,
            ])
          ),
        ];
      };
      commitAxis = () => {
        const revisionName = names.take('$revision');
        return viewCommit.commit(
          [exprStmt(call(member(geometry, 'publishInputs'), axisValues(rendered)))],
          [exprStmt(call(member(geometry, 'commit'), [id(revisionName)]))],
          {
            name: revisionName,
            render: () => call(member(geometry, 'revisionFor'), axisValues(rendered)),
          },
          [exprStmt(call(member(geometry, 'publishInputs'), axisValues(live)))]
        );
      };
    }
    if (scroll && scrollGeometryName) {
      const geometry = id(scrollGeometryName);
      const hasInputValues = ir.props.length > 0 || ir.consumes.length > 0;
      const reportScope = names.scope();
      const facts = reportScope.take('$facts');
      const callback = scroll.callback;
      const callbackSample = callback ? functions.get(callback)?.params.length === 1 : false;
      const report = callback
        ? functionArrow(
            [param(facts)],
            block([
              exprStmt(
                call(actions('observeNativeAction'), [
                  invoke(callback, callbackSample ? [id(facts)] : [], snapshot),
                ])
              ),
            ])
          )
        : id('undefined');
      const readScrollInputs = functionArrow(
        [],
        block([
          ...(hasInputValues ? [variable(id(current), readOwner())] : []),
          f.createReturnStatement(
            f.createObjectLiteralExpression(
              scroll.inputs.map((input) => property(input.name, invoke(input.fn, [], snapshot))),
              true
            )
          ),
        ])
      );
      viewGroups.push(
        exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
        ...(hasInputValues ? [variable(id(current), readOwner())] : []),
        exprStmt(
          call(
            member(geometry, 'publishInputs'),
            scroll.inputs.map((input) => invoke(input.fn, [], snapshot))
          )
        ),
        exprStmt(
          call(id(imports.add('@proto.ui/compiler/support/viewport', 'bindScroll')), [
            geometry,
            id(root),
            id(signal),
            f.createStringLiteral(scroll.mode ?? ''),
            readScrollInputs,
            report,
            ...(windowCap ? [f.createTrue()] : []),
          ])
        )
      );
      if (windowCap && windowName && windowRequestName && windowRefresh && windowRenderItem) {
        const windowId = id(windowName);
        const callback = windowCap.callback;
        const callbackSample = callback ? functions.get(callback)?.params.length === 1 : false;
        const reportScope = names.scope();
        const facts = reportScope.take('$facts');
        const reportWindow = callback
          ? functionArrow(
              [param(facts)],
              block([
                exprStmt(
                  call(actions('observeNativeAction'), [
                    invoke(callback, callbackSample ? [id(facts)] : [], snapshot),
                  ])
                ),
              ])
            )
          : id('undefined');
        const readEnv = new Map(live);
        for (const input of ir.props) readEnv.set(input.id, member(id(current), input.name));
        const preserveAnchor = capInputFn(scroll, 'preserveAnchor');
        const readWindowInputs = functionArrow(
          [],
          block([
            variable(id(current), readOwner()),
            f.createReturnStatement(
              f.createObjectLiteralExpression(
                [
                  ...windowCap.inputs.map((input) =>
                    property(input.name, invoke(input.fn, [], readEnv))
                  ),
                  ...(preserveAnchor
                    ? [property('preserveAnchor', invoke(preserveAnchor, [], readEnv))]
                    : []),
                ],
                true
              )
            ),
          ])
        );
        viewGroups.push(
          exprStmt(
            call(member(windowId, 'attach'), [
              geometry,
              id(root),
              id(signal),
              f.createStringLiteral(scroll.mode ?? 'vertical'),
              readWindowInputs,
              windowRefresh.trigger,
              reportWindow,
            ])
          )
        );
      }
    }
    const viewPublisher = publishView;
    // Capture live values, never the segment draft. Reserve every changed observer
    // after the entire field group is visible and before effect delivery can reenter.
    const publishSegment =
      (values: Environment): NonNullable<TsCommit['publish']> =>
      (keys, scope) => {
        const synced = syncNativeControl(keys);
        const provided = announce(keys, scope);
        const observed = affectedObservers(info.observers, keys);
        const commit = [
          ...publish(keys, values),
          ...synced,
          ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
          ...(publishHitParticipation ? [exprStmt(call(publishHitParticipation))] : []),
          ...provided.notify(keys),
        ];
        if (!observed.length) return [...provided.capture, ...commit];
        const reads = observed.some(({ watched }) =>
          watched.some((key) => info.behaviors.get(key)!.readsInputs)
        );
        if (!reads)
          return [...provided.capture, ...observeChanges(observed, live, live, commit, scope)];
        // A watched value that mixes a committed field with inputs reads the
        // owner's accepted record, never a render capture.
        const inputs = id(scope.take('$accepted'));
        const environment = new Map(live);
        for (const input of ir.props) environment.set(input.id, member(inputs, input.name));
        for (const [key, value] of acceptedContexts) environment.set(key, value(inputs));
        return [
          ...provided.capture,
          variable(inputs.text, call(member(owner, 'read'))),
          ...observeChanges(observed, environment, environment, commit, scope),
        ];
      };
    const taskSupport = (name: string, typeOnly = false) =>
      id(imports.add('@proto.ui/compiler/support/owned-tasks', name, name, typeOnly));
    const groups = new Map(
      ir.tasks.map(({ fn }) => [fn, id(names.take(`$${functions.get(fn)!.binding.name}Tasks`))])
    );
    const delivery: TsDelivery = {
      owner,
      support: actions,
      ...(readsListener && { input: param(current) }),
      signal: (target, value) => signals.get(target)!(value),
      task: (kind, target, args, scope) =>
        tsTaskCall(
          groups.get(target)!,
          scope,
          kind === 'start'
            ? { run: id(fnNames.get(target)!), args, observe: taskSupport('observeNativeTask') }
            : undefined
        ),
      ...(focusRovingProvider
        ? {
            capability: (cap: string, op: string | undefined, args: readonly ts.Expression[]) => {
              if (cap !== 'focusRoving' || !op)
                reject('host-lowering', ir.source, `Cannot deliver ${cap}.${op ?? ''}.`);
              return call(member(focusRovingProvider!, op), args);
            },
          }
        : {}),
    };
    for (const task of ir.tasks) {
      const fn = functions.get(task.fn)!,
        facts = info.behaviors.get(task.fn)!,
        plan = facts.task!,
        group = groups.get(task.fn)!,
        typeName = names.take(`${fn.binding.name}View`),
        viewType = f.createTypeReferenceNode(typeName),
        types = [viewType, typeOf(fn.binding.type)],
        controlType = f.createTypeReferenceNode(taskSupport('TaskControl', true), types),
        exitType = f.createTypeReferenceNode(taskSupport('TaskExit', true), types),
        enter = names.take('$enter'),
        run = names.take('$body'),
        view = names.take('$view'),
        control = names.take('$task'),
        scope = names.scope(),
        locals = new Map<string, string>(),
        environment: Environment = new Map(),
        members: ts.TypeElement[] = [],
        initial: ts.PropertyAssignment[] = [];
      // Each entry receives a fresh draft. Lexical parameters and captured operands
      // survive suspension; state and input reads use the accepted segment snapshot.
      const slot = (key: string, type: ts.TypeNode, value: ts.Expression) => {
        members.push(f.createPropertySignature(undefined, propertyName(key), undefined, type));
        initial.push(property(key, value));
        return member(id(view), key);
      };
      for (const [key, { field }] of fields)
        if (facts.reads.has(key) || facts.writes.has(key))
          environment.set(key, slot(key, typeOf(field.binding.type), live.get(key)!));
      if (facts.readsInputs)
        for (const input of [...ir.props, ...contexts])
          if (facts.reads.has(input.id))
            environment.set(input.id, slot(input.id, typeOf(input.type), snapshot.get(input.id)!));
      let output: ts.Expression | undefined;
      if (facts.execution.effects) {
        let key = '$outcome';
        while (environment.has(key)) key += '_';
        output = slot(
          key,
          f.createTypeReferenceNode(actions('ActionResult', true)),
          actions('committed')
        );
      }
      declarations.push(
        f.createTypeAliasDeclaration(
          undefined,
          typeName,
          undefined,
          f.createTypeLiteralNode(members)
        )
      );
      const params = [param(view, viewType), param(control, controlType)];
      const args = fn.params.map((binding) => {
        const name = scope.take(binding.name);
        locals.set(binding.id, name);
        return param(name, typeOf(binding.type));
      });
      const taskBody = statements(
        fn.body,
        environment,
        locals,
        scope,
        new Map(),
        (failure) => [
          f.createThrowStatement(
            f.createNewExpression(actions('ActionFailure'), undefined, [
              f.createStringLiteral(failure.reason),
              plainNode(failure.source),
            ])
          ),
        ],
        {
          set(target, value) {
            return [exprStmt(f.createAssignment(environment.get(target)!, value))];
          },
          commit: {
            delivery,
            result: { outcome: output },
            publish: publishSegment(environment),
          },
          task: {
            plan,
            view,
            control,
            joinSignature: () => ({ parameters: params, type: exitType }),
            command: externs.command(),
          },
        }
      );
      body.push(
        withOrigin(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            fnNames.get(task.fn)!,
            undefined,
            [...params, ...args],
            exitType,
            block(taskBody)
          ),
          fn.binding.source,
          fn.binding.name
        )
      );
      const commitSegment = functionArrow(
        [param(run)],
        block([
          variable(view, f.createObjectLiteralExpression(initial, true), viewType),
          exprStmt(call(id(run), [id(view)])),
          f.createReturnStatement(output ?? call(actions('finishAction'), [owner])),
        ])
      );
      const dispatch = functionArrow(
        [param(enter)],
        call(actions('dispatchAction'), [
          owner,
          functionArrow(
            facts.readsInputs ? [param(current)] : [],
            call(id(enter), [commitSegment])
          ),
        ])
      );
      const viewOwned = task.lifetime === 'view';
      body.push(
        host.stable(
          group.text,
          f.createNewExpression(taskSupport('OwnedTaskGroup'), types, [
            f.createStringLiteral(task.policy),
            dispatch,
            ...(viewOwned ? [f.createTrue()] : []),
          ])
        )
      );
      if (viewOwned) viewGroups.push(exprStmt(call(member(group, 'bindView'), [id(signal)])));
      retire.push(exprStmt(call(member(group, 'dispose'))));
    }
    const elements = (name: string) => id(imports.add('@proto.ui/compiler/support/elements', name));
    const presses: ts.PropertyAssignment[] = [];
    if (overlay && !compositeOverlay) {
      const portalHost = host.portal,
        viewCommit = host.viewCommit;
      if (!portalHost || !viewCommit)
        reject(
          'host-lowering',
          overlay.source,
          `${unit.description.name} host binding has no portal realization for overlay.`,
          [ir.id]
        );
      const portal = portalHost();
      const geometryName = names.take('$geometry'),
        geometry = id(geometryName),
        overlayName = names.take('$overlay'),
        overlayController = id(overlayName);
      body.push(
        host.stable(
          geometryName,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
            undefined,
            []
          )
        ),
        host.stable(
          overlayName,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/overlay', 'OverlaySurface')),
            undefined,
            []
          )
        ),
        ...portal.setup
      );
      const findInput = (name: string) => overlay.inputs.find((input) => input.name === name);
      const openInput = findInput('open')!,
        portalInput = findInput('portal'),
        containerInput = findInput('container'),
        readScope = names.scope(),
        readOpen = readScope.take('$open'),
        readPortal = portalInput ? readScope.take('$portal') : undefined,
        readContainer = containerInput ? readScope.take('$container') : undefined;
      const readInputs = [
        variable(current, readOwner()),
        variable(readOpen, read(openInput.fn, snapshot)),
        ...(readPortal ? [variable(readPortal, read(portalInput!.fn, snapshot))] : []),
        ...(readContainer ? [variable(readContainer, read(containerInput!.fn, snapshot))] : []),
        f.createReturnStatement(
          f.createObjectLiteralExpression(
            [
              property('open', id(readOpen)),
              property('shown', id(readOpen)),
              ...(readPortal ? [property('portal', id(readPortal))] : []),
              ...(readContainer ? [property('container', id(readContainer))] : []),
            ],
            true
          )
        ),
      ];
      const overlayOwner = portal.owner
        ? portal.owner(overlayController)
        : f.createAsExpression(
            member(overlayController, 'owner'),
            f.createTypeReferenceNode('HTMLElement')
          );
      viewGroups.push(
        exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
        ...(portal.beforeAttach ? portal.beforeAttach(id(root), overlayOwner, id(signal)) : []),
        exprStmt(
          call(member(overlayController, 'attach'), [
            geometry,
            id(root),
            overlayOwner,
            id(signal),
            arrow(block(readInputs)),
            f.createObjectLiteralExpression([], true),
          ])
        )
      );
      // Initial host setup runs before the render closure on Vue. Read the
      // admitted live values here; the owner-backed callback above supplies
      // current props on every later projection.
      const renderValues = overlay.inputs.map((input) => read(input.fn, rendered));
      const liveValues = overlay.inputs.map((input) => read(input.fn, live));
      const publish = [exprStmt(call(member(geometry, 'publishInputs'), renderValues))];
      const livePublish = [exprStmt(call(member(geometry, 'publishInputs'), liveValues))];
      const revisionName = names.take('$revision');
      const revision = id(revisionName);
      body.push(
        ...viewCommit.commit(
          publish,
          [
            exprStmt(call(member(overlayController, 'project'), [])),
            exprStmt(call(member(geometry, 'commit'), [revision])),
          ],
          {
            name: revisionName,
            render: () =>
              call(
                member(geometry, 'revisionFor'),
                overlay.inputs.map((input) => read(input.fn, rendered))
              ),
          },
          livePublish
        )
      );
      overlayOpen = () => read(openInput.fn);
      const track = overlay.inputs.map((input) => read(input.fn, rendered));
      overlayWrap = (view) => portal.wrap(view, overlayController, track);
    }
    if (compositeOverlay && overlay) {
      const portalHost = host.portal,
        viewCommit = host.viewCommit;
      if (!portalHost || !viewCommit || (presenceCap && !viewCommit.refresh))
        reject(
          'host-lowering',
          overlay.source,
          `${unit.description.name} host binding has no composite overlay realization.`,
          [ir.id]
        );
      const portal = portalHost();
      const refresh = presenceCap ? viewCommit.refresh!() : undefined;
      const geometryName = names.take('$geometry'),
        geometry = id(geometryName),
        overlayName = names.take('$overlay'),
        overlayController = id(overlayName);
      const presenceName = presenceCap ? names.take('$presence') : undefined;
      const presence = presenceName ? id(presenceName) : undefined;
      body.push(
        host.stable(
          geometryName,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
            undefined,
            []
          )
        ),
        host.stable(
          overlayName,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/overlay', 'OverlaySurface')),
            undefined,
            []
          )
        ),
        ...(presenceName
          ? [
              host.stable(
                presenceName,
                f.createNewExpression(
                  id(
                    imports.add(
                      '@proto.ui/compiler/support/structural-presence',
                      'StructuralPresence'
                    )
                  ),
                  undefined,
                  []
                )
              ),
            ]
          : []),
        ...portal.setup,
        ...(refresh?.setup ?? [])
      );
      const presentationCaps = ir.capabilities.filter(
        (cap) =>
          cap.kind === 'overlay' ||
          cap.kind === 'presence' ||
          cap.kind === 'positioning' ||
          cap.kind === 'focusScope' ||
          cap.kind === 'boundary'
      );
      const inputValues = (environment: Environment) =>
        presentationCaps.flatMap((cap) => cap.inputs.map((input) => read(input.fn, environment)));
      const presentationReadsInputs = presentationCaps.some((cap) =>
        cap.inputs.some((input) => info.behaviors.get(input.fn)!.readsInputs)
      );
      const readFresh = (): readonly ts.Statement[] =>
        presentationReadsInputs ? [variable(current, readOwner())] : [];
      const findOverlayInput = (name: string) =>
        overlay.inputs.find((input) => input.name === name);
      const openInput = findOverlayInput('open')!;
      const presentInput = presenceCap?.inputs.find((input) => input.name === 'present');
      const keepsExpr = (environment: Environment): ts.Expression =>
        presence && presentInput
          ? f.createLogicalOr(
              read(openInput.fn, environment),
              call(member(presence, 'keepsContent'), [read(presentInput.fn, environment)])
            )
          : read(openInput.fn, environment);
      const capabilityObject = (cap: CapabilityUse, environment: Environment) =>
        f.createObjectLiteralExpression(
          [
            ...cap.inputs.map((input) => property(input.name, read(input.fn, environment))),
            ...Object.entries(cap.policies ?? {}).map(([key, value]) =>
              property(key, f.createStringLiteral(String(value)))
            ),
          ],
          true
        );
      const report = (cap: CapabilityUse | undefined): ts.Expression => {
        const callback = cap?.callback;
        if (!callback) return id('undefined');
        const fn = functions.get(callback);
        if (!fn) return id('undefined');
        const callbackId = id(fnNames.get(callback)!);
        if (fn.params.length === 0)
          return arrow(block([exprStmt(call(actions('observeNativeAction'), [call(callbackId)]))]));
        const sample = names.scope().take('$sample');
        return functionArrow(
          [param(sample)],
          block([exprStmt(call(actions('observeNativeAction'), [call(callbackId, [id(sample)])]))])
        );
      };
      const readOverlayInputs = arrow(
        block([
          ...readFresh(),
          f.createReturnStatement(
            f.createObjectLiteralExpression(
              [
                ...overlay.inputs.map((input) => property(input.name, read(input.fn, snapshot))),
                property('shown', keepsExpr(snapshot)),
                ...(positioningCap
                  ? [property('position', capabilityObject(positioningCap, snapshot))]
                  : []),
                ...(focusScopeCap
                  ? [property('scope', capabilityObject(focusScopeCap, snapshot))]
                  : []),
                ...(boundaryCap
                  ? [property('boundary', capabilityObject(boundaryCap, snapshot))]
                  : []),
              ],
              true
            )
          ),
        ])
      );
      const overlayOwner = portal.owner
        ? portal.owner(overlayController)
        : f.createAsExpression(
            member(overlayController, 'owner'),
            f.createTypeReferenceNode('HTMLElement')
          );
      const regionParts: ts.PropertyAssignment[] = [];
      const regions = overlay.meta?.regions;
      if (regions && typeof regions === 'object' && !Array.isArray(regions)) {
        const familyId = (regions as Record<string, unknown>).family;
        const participant = typeof familyId === 'string' ? bodyParts.get(familyId) : undefined;
        const domain = participant ? member(participant, 'domain') : undefined;
        if (domain) {
          for (const key of ['trigger', 'anchor'] as const) {
            const role = (regions as Record<string, unknown>)[key];
            if (typeof role !== 'string') continue;
            regionParts.push(
              property(
                key,
                arrow(
                  block([
                    f.createReturnStatement(
                      f.createConditionalExpression(
                        domain,
                        undefined,
                        call(member(domain, 'surfacesOf'), [f.createStringLiteral(role)]),
                        undefined,
                        f.createArrayLiteralExpression([])
                      )
                    ),
                  ])
                )
              )
            );
          }
        }
      }
      viewGroups.push(
        exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
        ...(portal.beforeAttach ? portal.beforeAttach(id(root), overlayOwner, id(signal)) : []),
        exprStmt(
          call(member(overlayController, 'attach'), [
            geometry,
            id(root),
            overlayOwner,
            id(signal),
            readOverlayInputs,
            f.createObjectLiteralExpression(regionParts, true),
            report(boundaryCap),
            report(positioningCap),
          ])
        ),
        ...(presence && presenceCap && refresh
          ? [
              exprStmt(
                call(member(presence, 'attach'), [
                  geometry,
                  id(signal),
                  f.createStringLiteral(presenceCap.mode ?? ''),
                  arrow(
                    block([
                      ...readFresh(),
                      f.createReturnStatement(
                        f.createObjectLiteralExpression(
                          presenceCap.inputs.map((input) =>
                            property(input.name, read(input.fn, snapshot))
                          ),
                          true
                        )
                      ),
                    ])
                  ),
                  refresh.trigger,
                  report(presenceCap),
                ])
              ),
            ]
          : [])
      );
      if (info.writtenFields.size > 0) {
        publishView = id(names.take('$publishView'));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publishView,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([
              ...readFresh(),
              exprStmt(call(member(geometry, 'publishInputs'), inputValues(snapshot))),
            ])
          )
        );
      }
      const revisionName = names.take('$revision');
      const revision = id(revisionName);
      body.push(
        ...viewCommit.commit(
          [exprStmt(call(member(geometry, 'publishInputs'), inputValues(rendered)))],
          [
            exprStmt(call(member(overlayController, 'project'), [])),
            exprStmt(call(member(geometry, 'commit'), [revision])),
          ],
          {
            name: revisionName,
            render: () => call(member(geometry, 'revisionFor'), inputValues(rendered)),
          },
          [exprStmt(call(member(geometry, 'publishInputs'), inputValues(live)))]
        )
      );
      if (presence && presentInput) presenceGate = keepsExpr(rendered);
      else overlayOpen = () => read(openInput.fn);
      const track = overlay.inputs.map((input) => read(input.fn, rendered));
      overlayWrap = (view) => portal.wrap(view, overlayController, track);
    }
    if (focus && focusTarget) {
      const publish = focus.meta!.publish!,
        scope = names.scope(),
        focused = scope.take('focused'),
        visible = scope.take('visible'),
        focusDisabled = [...rootDisabled, capInputFn(focus, 'disabled')].filter(
          (fn): fn is string => fn !== undefined
        ),
        enabled = focusDisabled.length
          ? functionArrow(
              [],
              block([
                ...(focusDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
                  ? [variable(current, readOwner())]
                  : []),
                f.createReturnStatement(
                  f.createLogicalNot(
                    focusDisabled
                      .map((fn) => read(fn, snapshot))
                      .reduce((left, right) => f.createLogicalOr(left, right))
                  )
                ),
              ])
            )
          : undefined;
      viewGroups.push(
        exprStmt(
          call(member(focusTarget, 'attach'), [
            id(root),
            id(signal),
            functionArrow(
              [param(focused), param(visible)],
              call(actions('observeNativeAction'), [
                invoke(publish, [id(focused), id(visible)], snapshot),
              ])
            ),
            ...(enabled ? [enabled] : [id('undefined')]),
            ...(triggerRoute ? [triggerRoute] : []),
          ])
        )
      );
    }
    if (focusRovingMember && focus) {
      const status: ts.ObjectLiteralElementLike[] = [];
      for (const name of ['selected', 'active'] as const) {
        const fn = capInputFn(focus, name);
        if (fn) status.push(property(name, read(fn, live)));
      }
      viewGroups.push(
        exprStmt(
          call(member(focusRovingMember, 'attach'), [
            id(root),
            id(signal),
            arrow(f.createObjectLiteralExpression(status, true)),
          ])
        )
      );
    }
    const preferencePublish = preferences?.meta?.publish;
    if (preferencePublish && preferenceObserver && preferenceItems.length) {
      const values = names.take('$preferenceValues');
      viewGroups.push(
        exprStmt(
          call(member(preferenceObserver, 'attach'), [
            id(root),
            id(signal),
            functionArrow(
              [param(values)],
              block([
                exprStmt(
                  call(actions('observeNativeAction'), [
                    invoke(
                      preferencePublish,
                      preferenceItems.map((_, index) =>
                        f.createElementAccessExpression(id(values), f.createNumericLiteral(index))
                      ),
                      snapshot
                    ),
                  ])
                ),
              ])
            ),
            ...(reservedProps.has('preferenceSource')
              ? [member(readOwner(), 'preferenceSource')]
              : []),
          ])
        )
      );
    }
    if (inputGroups) {
      for (const group of inputGroups.values()) {
        const scope = names.scope();
        const binding = lowerDomConnection(
          group,
          scope,
          id(root),
          id(signal),
          elements,
          functions,
          (fn, args) => call(actions('observeNativeAction'), [invoke(fn, args, snapshot)]),
          (predicates, args, before) => {
            const entry = responseSnapshot(
              scope,
              before,
              predicates,
              info,
              (dep) => snapshot.get(dep)!,
              () => variable(current, readOwner())
            );
            return predicates.map((pred) => invoke(pred.binding.id, args(pred), entry));
          }
        );
        if (binding.listen) viewGroups.push(binding.listen);
        else
          presses.push(property(binding.phase, f.createArrayLiteralExpression([binding.handler])));
      }
    }
    if (
      accessible?.callback &&
      !ir.connections?.some((connection) => connection.event === 'press.commit')
    )
      presses.push(
        property(
          'commit',
          f.createArrayLiteralExpression([
            arrow(
              block([
                exprStmt(
                  call(actions('observeNativeAction'), [invoke(accessible.callback, [], snapshot)])
                ),
              ])
            ),
          ])
        )
      );
    if (presses.length || (triggerRoute && publicOwner)) {
      const enabled = rootDisabled.length
        ? [
            arrow(
              block([
                ...(rootDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
                  ? [variable(current, readOwner())]
                  : []),
                f.createReturnStatement(
                  f.createLogicalNot(
                    rootDisabled
                      .map((fn) => read(fn, snapshot))
                      .reduce((left, right) => f.createLogicalOr(left, right))
                  )
                ),
              ])
            ),
          ]
        : [];
      viewGroups.push(
        exprStmt(
          triggerRoute
            ? call(member(triggerRoute, 'attach'), [
                id(root),
                id(signal),
                member(readOwner(), 'puiTriggerParent'),
                triggerLeaf ? f.createTrue() : f.createFalse(),
                f.createObjectLiteralExpression(presses),
                ...enabled,
              ])
            : call(elements('bindPress'), [
                id(root),
                id(signal),
                f.createObjectLiteralExpression(presses),
                ...enabled,
              ])
        )
      );
    }
    if (nativeCap && nativeControlVar) {
      const callback = nativeCap.callback;
      let onFact: ts.Expression | undefined;
      if (callback) {
        const factScope = names.scope();
        const factName = factScope.take('$facts');
        onFact = functionArrow(
          [param(factName)],
          block([
            exprStmt(
              call(actions('observeNativeAction'), [invoke(callback, [id(factName)], snapshot)])
            ),
          ])
        );
      }
      viewGroups.push(
        exprStmt(
          call(member(nativeControlVar, 'attach'), [
            id(root),
            id(signal),
            ...(onFact ? [onFact] : []),
          ])
        )
      );
    }
    if (attachGeometry) viewGroups.push(...attachGeometry(root, signal));
    if (attachHitParticipation) viewGroups.push(...attachHitParticipation(root, signal));
    if (attachViewInputs) viewGroups.push(...attachViewInputs(root, signal));
    if (attachAxis) viewGroups.push(...attachAxis(root, signal));
    if (attachPresence) viewGroups.push(...attachPresence(root, signal));
    if (focusRovingCap && focusRovingProvider) {
      viewGroups.push(
        exprStmt(
          call(member(focusRovingProvider, 'attach'), [
            id(root),
            id(signal),
            arrow(
              f.createObjectLiteralExpression(
                [
                  ...focusRovingCap.inputs.map((input) =>
                    property(
                      input.name,
                      input.name === 'orientation'
                        ? f.createAsExpression(
                            read(input.fn, live),
                            f.createTypeReferenceNode(
                              id(
                                imports.add(
                                  '@proto.ui/compiler/support/focus-roving',
                                  'RovingOrientation',
                                  'RovingOrientation',
                                  true
                                )
                              ),
                              undefined
                            )
                          )
                        : read(input.fn, live)
                    )
                  ),
                  ...Object.entries(focusRovingCap.policies ?? {}).map(([key, value]) =>
                    property(key, f.createStringLiteral(String(value)))
                  ),
                ],
                true
              )
            ),
          ])
        )
      );
    }
    for (const claim of claims) {
      const focusOptions =
        claim.roleSpec.focusSelf && focusTarget ? names.scope().take('$options') : undefined;
      const surfaceMembers: ts.ObjectLiteralElementLike[] = [
        ...(focusOptions && focusTarget
          ? [
              property(
                'focusSelf',
                functionArrow(
                  [
                    f.createParameterDeclaration(
                      undefined,
                      undefined,
                      focusOptions,
                      f.createToken(ts.SyntaxKind.QuestionToken),
                      f.createTypeReferenceNode(
                        imports.add(
                          '@proto.ui/compiler/support/traits',
                          'FocusRequestOptions',
                          'FocusRequestOptions',
                          true
                        )
                      )
                    ),
                  ],
                  call(member(focusTarget, 'focusSelf'), [id(focusOptions)])
                )
              ),
            ]
          : []),
        ...claim.roleSpec.states.map((state) => {
          const projFn = ir.projections.find((item) => item.name === state.name)!.fn;
          const value = read(projFn, accepted);
          return property(
            state.name,
            info.behaviors.get(projFn)!.readsInputs
              ? arrow(block([variable(current, readOwner()), f.createReturnStatement(value)]))
              : arrow(value)
          );
        }),
        ...claim.roleSpec.actions.map((action) => {
          const actionFn = ir.actions.find((item) => item.name === action.name)!.fn;
          const scope = names.scope();
          const argNames = action.params.map((_, index) => scope.take(`a${index}`));
          return property(
            action.name,
            functionArrow(
              action.params.map((type, index) => param(argNames[index]!, typeOf(type))),
              call(actions('observeNativeAction'), [
                call(
                  id(fnNames.get(actionFn)!),
                  argNames.map((arg) => id(arg))
                ),
              ])
            )
          );
        }),
      ];
      const attachArgs: ts.Expression[] = [
        id(root),
        id(signal),
        f.createObjectLiteralExpression(surfaceMembers),
      ];
      if (claim.subs.length) {
        const subScope = names.scope();
        const domainParam = subScope.take('$d');
        attachArgs.push(
          functionArrow(
            [param(domainParam)],
            f.createArrayLiteralExpression(
              claim.subs.map((sub) => {
                const hasParam = functions.get(sub.fn)!.params.length > 0;
                const partsParam = hasParam ? subScope.scope().take('$p') : undefined;
                return call(member(id(domainParam), 'subscribe'), [
                  f.createStringLiteral(sub.role),
                  functionArrow(
                    partsParam ? [param(partsParam)] : [],
                    call(actions('observeNativeAction'), [
                      call(id(fnNames.get(sub.fn)!), partsParam ? [id(partsParam)] : []),
                    ])
                  ),
                ]);
              })
            )
          )
        );
      } else if (triggerRoute) {
        attachArgs.push(id('undefined'));
      }
      if (triggerRoute) attachArgs.push(arrow(member(triggerRoute, 'surface')));
      viewGroups.push(exprStmt(call(member(id(claim.partName), 'attach'), attachArgs)));
    }
    const accessiblePartsMeta = accessible?.meta?.parts ?? [];
    const accessibleRelationsMeta = accessible?.meta?.relations ?? [];
    if (partRelationsName && (accessiblePartsMeta.length || accessibleRelationsMeta.length)) {
      const ownPartEntry = accessiblePartsMeta[0];
      const ownClaim = ownPartEntry
        ? claims.find((claim) => claim.family.family.id === ownPartEntry.family)
        : undefined;
      viewGroups.push(
        exprStmt(
          call(member(id(partRelationsName), 'attach'), [
            f.createArrayLiteralExpression(
              claims.map((claim) =>
                f.createObjectLiteralExpression([
                  property('family', f.createStringLiteral(claim.family.family.id)),
                  property('domain', member(id(claim.partName), 'domain')),
                ])
              )
            ),
            ownClaim ? id(ownClaim.partName) : id('undefined'),
            ownClaim ? f.createStringLiteral(ownClaim.role) : id('undefined'),
            id(root),
            id(signal),
          ])
        )
      );
    }
    if (material) {
      const geometry = id(names.take('$geometry'));
      const materialSurface = id(names.take('$material'));
      body.push(
        host.stable(
          geometry.text,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
            undefined,
            []
          )
        ),
        host.stable(
          materialSurface.text,
          f.createNewExpression(
            id(imports.add('@proto.ui/compiler/support/material', 'MaterialSurface')),
            undefined,
            []
          )
        )
      );
      const readSyncPref = () =>
        published ? member(published, 'preferenceSource') : preferenceSourceRaw!;
      const readSyncProvider = () =>
        published ? member(published, 'materialProvider') : materialProviderRaw!;
      body.push(
        ...host.sync(
          [readSyncPref(), readSyncProvider()],
          arrow(
            block([
              exprStmt(
                call(member(materialSurface, 'update'), [readSyncPref(), readSyncProvider()])
              ),
            ])
          )
        )
      );
      const styleValue = (environment: Environment) => {
        if (ir.view.kind !== 'element' || !ir.view.style) return undefined;
        const literal = trivialPureValue(functions.get(ir.view.style));
        return literal?.kind === 'lit' && literal.value.kind === 'tokens'
          ? f.createStringLiteral(literal.value.values.join(' '))
          : call(member(read(ir.view.style, environment), 'join'), [f.createStringLiteral(' ')]);
      };
      const materialVals = (
        environment: Environment,
        pref: () => ts.Expression,
        provider: () => ts.Expression
      ): ts.Expression[] => {
        const vals: ts.Expression[] = [];
        for (const rule of materialRules) {
          const when = capInputFn(rule, 'when');
          if (when) vals.push(read(when, environment));
        }
        const style = styleValue(environment);
        if (style) vals.push(style);
        vals.push(pref(), provider());
        return vals;
      };
      const readLivePref = () => member(id(current), 'preferenceSource');
      const readLiveProvider = () => member(id(current), 'materialProvider');
      const candidateType = f.createArrayTypeNode(
        f.createTypeReferenceNode(
          imports.add(
            '@proto.ui/compiler/support/material',
            'MaterialCandidate',
            'MaterialCandidate',
            true
          )
        )
      );
      const candidateScope = names.scope();
      const candidates = id(candidateScope.take('$candidates'));
      const ruleReadsInputs = materialRules.some((rule) => {
        const when = capInputFn(rule, 'when');
        return Boolean(when && info.behaviors.get(when)!.readsInputs);
      });
      const readCandidates = arrow(
        block([
          ...(ruleReadsInputs ? [variable(current, readOwner())] : []),
          variable(candidates.text, f.createArrayLiteralExpression(), candidateType),
          ...materialRules.map((rule) =>
            f.createIfStatement(
              read(capInputFn(rule, 'when')!, snapshot),
              block([exprStmt(call(member(candidates, 'push'), [plainNode(rule.meta!.candidate)]))])
            )
          ),
          f.createReturnStatement(candidates),
        ])
      );
      let pubViewId: ts.Identifier | undefined;
      const ensurePubView = () => {
        if (!pubViewId) {
          pubViewId = id(names.take('$pubView'));
          const rev = names.scope().take('$rev');
          body.push(
            variable(
              pubViewId.text,
              f.createArrowFunction(
                undefined,
                undefined,
                [],
                f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword),
                undefined,
                block([
                  variable(current, readOwner()),
                  variable(
                    rev,
                    call(
                      member(geometry, 'revisionFor'),
                      materialVals(snapshot, readLivePref, readLiveProvider)
                    )
                  ),
                  exprStmt(
                    call(
                      member(geometry, 'publishInputs'),
                      materialVals(snapshot, readLivePref, readLiveProvider)
                    )
                  ),
                  f.createReturnStatement(id(rev)),
                ])
              )
            )
          );
        }
        return pubViewId;
      };
      const viewCommit = host.commitView!({
        renderRevision: () =>
          call(
            member(geometry, 'revisionFor'),
            materialVals(rendered, readSyncPref, readSyncProvider)
          ),
        renderPublish: () =>
          exprStmt(
            call(
              member(geometry, 'publishInputs'),
              materialVals(rendered, readSyncPref, readSyncProvider)
            )
          ),
        livePublish: () => call(ensurePubView()),
        commit: (revision) => exprStmt(call(member(geometry, 'commit'), [revision])),
      });
      body.push(...viewCommit.setup);
      const attachRev = viewCommit.attachCommit ? names.scope().take('$rev') : undefined;
      let materialReport: ts.Expression = id('undefined');
      if (material.callback) {
        const callbackFn = functions.get(material.callback)!;
        const callbackId = id(fnNames.get(material.callback)!);
        if (callbackFn.params.length === 0) {
          materialReport = arrow(
            block([exprStmt(call(actions('observeNativeAction'), [call(callbackId)]))])
          );
        } else {
          const sampleParam = names.scope().take('$sample');
          materialReport = functionArrow(
            [param(sampleParam)],
            block([
              exprStmt(call(actions('observeNativeAction'), [call(callbackId, [id(sampleParam)])])),
            ])
          );
        }
      }
      viewGroups.push(
        exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
        variable(current, readOwner()),
        ...(attachRev
          ? [
              variable(
                attachRev,
                call(
                  member(geometry, 'revisionFor'),
                  materialVals(snapshot, readLivePref, readLiveProvider)
                )
              ),
            ]
          : []),
        exprStmt(
          call(
            member(geometry, 'publishInputs'),
            materialVals(snapshot, readLivePref, readLiveProvider)
          )
        ),
        exprStmt(
          call(member(materialSurface, 'attach'), [
            geometry,
            id(root),
            id(signal),
            plainNode(portableMaterialSlot(material.meta?.material)),
            readCandidates,
            materialReport,
            readLivePref(),
            readLiveProvider(),
          ])
        ),
        ...(attachRev ? [viewCommit.attachCommit!(id(attachRev))] : [])
      );
    }
    const projectionFields = ir.projections.map(({ name, fn }) => {
      const projBinding = functions.get(fn)!.binding;
      const type = typeOf(projBinding.type);
      properties.push(
        withOrigin(
          f.createGetAccessorDeclaration(
            undefined,
            propertyName(name),
            [],
            type,
            block([
              info.behaviors.get(fn)!.readsInputs
                ? variable(current, readOwner())
                : exprStmt(readOwner()),
              withOrigin(
                f.createReturnStatement(invoke(fn, [], snapshot)),
                projBinding.source,
                name
              ),
            ])
          ),
          projBinding.source,
          name
        )
      );
      return readonlyField(name, type);
    });
    if (hasHandle)
      declarations.push(
        f.createInterfaceDeclaration(
          exported,
          projectionName,
          undefined,
          undefined,
          projectionFields
        )
      );
    if (ir.projections.length)
      publicAppearance = fixed.length
        ? member(published ?? id(renderInputs), 'appearance')
        : appearance();
    for (const fn of functions.values()) {
      if (fn.phase !== 'action') continue;
      const key = fn.binding.id,
        facts = info.behaviors.get(key)!,
        { stageWrites, reenter } = facts.execution,
        scope = names.scope(),
        locals = new Map<string, string>(),
        environment = new Map(snapshot),
        result = typeOf(fn.binding.type),
        implicitUnit = reenter && fn.binding.type === 'unit',
        dispatchType = f.createTypeReferenceNode(actions('ActionDispatch', true), [result]),
        prefix: ts.Statement[] = [],
        actionBody: ts.Statement[] = [];
      if (!reenter || fn.params.length)
        prefix.push(
          f.createIfStatement(
            f.createPrefixUnaryExpression(
              ts.SyntaxKind.ExclamationToken,
              call(member(owner, 'active'))
            ),
            f.createReturnStatement(actions('disposed'))
          )
        );
      const params = fn.params.map((item) => {
        const name = scope.take(item.name);
        locals.set(item.id, name);
        const paramData = lookupDataType(ir.types, item.type);
        if (paramData?.kind !== 'part' && paramData?.kind !== 'parts') {
          const input = readValue(
            item.type,
            id(name),
            f.createStringLiteral(`${publicName}.${fn.binding.name}.${item.name}`)
          );
          prefix.push(
            exprStmt(
              item.type === 'tokens' || !SCALAR_READ[item.type]
                ? f.createAssignment(id(name), input)
                : input
            )
          );
        }
        return param(name, typeOf(item.type));
      });
      const cleanup = ir.unmounted?.includes(key) ? scope.take('$dispatch') : undefined;
      for (const action of ir.actions)
        if (action.fn === key) {
          handleMembers.push(
            f.createMethodSignature(
              undefined,
              propertyName(action.name),
              undefined,
              undefined,
              params,
              dispatchType
            )
          );
          const method = id(fnNames.get(key)!);
          properties.push(property(action.name, cleanup ? arrow(call(method)) : method));
        }
      // Cleanup actions are nullary. Their dispatcher is private to the implementation.
      const implementationParams = cleanup
        ? [
            f.createParameterDeclaration(
              undefined,
              undefined,
              cleanup,
              undefined,
              undefined,
              actions('dispatchAction')
            ),
          ]
        : params;
      if (stageWrites)
        for (const field of facts.writes) {
          const binding = fields.get(field)!.field.binding,
            name = scope.take(binding.name);
          actionBody.push(variable(name, live.get(field)!, typeOf(binding.type), true));
          environment.set(field, id(name));
        }
      // Direct writes are live at once; their providers notify at the commit.
      const provided = stageWrites ? undefined : announce([...facts.writes], scope);
      if (provided) actionBody.push(...provided.capture);
      actionBody.push(
        ...statements(
          fn.body,
          environment,
          locals,
          scope,
          new Map(),
          (failure) => [
            f.createReturnStatement(
              plainNode({ status: 'failed', reason: failure.reason, source: failure.source })
            ),
          ],
          {
            set(target, value) {
              return stageWrites
                ? [exprStmt(f.createAssignment(environment.get(target)!, value))]
                : cells.has(target)
                  ? publish([target], new Map([[target, value]]))
                  : fields.get(target)!.storage.write(value);
            },
            commit: {
              delivery,
              result: implicitUnit ? 'void' : fn.binding.type === 'unit' ? 'unit' : 'value',
              ...(stageWrites
                ? { publish: publishSegment(environment) }
                : updateNativeControl
                  ? {
                      publish: (keys: readonly string[]) => [
                        ...syncNativeControl(keys),
                        ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
                        ...(publishHitParticipation
                          ? [exprStmt(call(publishHitParticipation))]
                          : []),
                        ...(provided?.notify(keys) ?? []),
                      ],
                    }
                  : viewPublisher || publishHitParticipation || provided?.capture.length
                    ? {
                        publish: (keys: readonly string[]) => [
                          ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
                          ...(publishHitParticipation
                            ? [exprStmt(call(publishHitParticipation))]
                            : []),
                          ...(provided?.notify(keys) ?? []),
                        ],
                      }
                    : {}),
            },
          }
        )
      );
      const runParams = facts.readsInputs
        ? [
            param(
              current,
              reenter
                ? undefined
                : f.createTypeReferenceNode('ReturnType', [
                    f.createTypeQueryNode(f.createQualifiedName(owner, 'read')),
                  ])
            ),
          ]
        : [];
      const run = f.createArrowFunction(
        undefined,
        undefined,
        runParams,
        implicitUnit
          ? undefined
          : f.createTypeReferenceNode(actions('ActionResult', true), [result]),
        undefined,
        block(actionBody)
      );
      if (reenter)
        prefix.push(
          f.createReturnStatement(
            call(cleanup ? id(cleanup) : actions('dispatchAction'), [owner, run])
          )
        );
      else {
        const execute = scope.take('$run'),
          defer = actions('deferAction');
        prefix.push(
          variable(execute, run),
          f.createIfStatement(defer, f.createReturnStatement(call(defer, [owner, id(execute)]))),
          f.createReturnStatement(call(id(execute), facts.readsInputs ? [readOwner()] : []))
        );
      }
      body.push(
        withOrigin(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            fnNames.get(key)!,
            undefined,
            implementationParams,
            dispatchType,
            block(prefix)
          ),
          fn.binding.source,
          fn.binding.name
        )
      );
    }
    if (resetCmd && nativeControlVar) {
      handleMembers.push(
        f.createMethodSignature(
          undefined,
          propertyName(resetCmd),
          undefined,
          undefined,
          [],
          f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
        )
      );
      properties.push(
        property(
          resetCmd,
          arrow(
            block([
              f.createIfStatement(
                f.createPrefixUnaryExpression(
                  ts.SyntaxKind.ExclamationToken,
                  call(member(owner, 'active'))
                ),
                f.createReturnStatement()
              ),
              exprStmt(call(member(nativeControlVar, 'reset'))),
            ])
          )
        )
      );
    }
    if (focus?.meta?.command && focusTarget) {
      const command = focus.meta.command,
        options = f.createTypeReferenceNode(
          imports.add(
            '@proto.ui/compiler/support/traits',
            'FocusRequestOptions',
            'FocusRequestOptions',
            true
          )
        );
      handleMembers.push(
        f.createMethodSignature(
          undefined,
          propertyName(command),
          undefined,
          undefined,
          [
            f.createParameterDeclaration(
              undefined,
              undefined,
              'options',
              f.createToken(ts.SyntaxKind.QuestionToken),
              options
            ),
          ],
          f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
        )
      );
      properties.push(
        f.createMethodDeclaration(
          undefined,
          undefined,
          propertyName(command),
          undefined,
          undefined,
          [
            f.createParameterDeclaration(
              undefined,
              undefined,
              'options',
              f.createToken(ts.SyntaxKind.QuestionToken),
              options
            ),
          ],
          f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
          block([exprStmt(call(member(focusTarget, 'focusSelf'), [id('options')]))])
        )
      );
    }
    if (hasHandle) {
      declarations.push(
        f.createInterfaceDeclaration(
          exported,
          handleTypeName,
          undefined,
          [
            f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
              f.createExpressionWithTypeArguments(id(projectionName), undefined),
            ]),
          ],
          handleMembers
        )
      );
      publicHandle = { owner, typeName: handleTypeName, properties };
    }
    if (commitGeometry) body.push(...commitGeometry());
    if (commitHitParticipation) body.push(...commitHitParticipation());
    if (commitViewInputs) body.push(...commitViewInputs());
    if (commitAxis) body.push(...commitAxis());
    if (commitPresence) body.push(...commitPresence());
  }
  if (accessible && partRelationsName) {
    const module = '@proto.ui/compiler/support/anatomy',
      controller = id(partRelationsName),
      ownParts = accessible.meta?.parts ?? [],
      relations = accessible.meta?.relations ?? [];
    const partRelSyncEnv =
      captureInRender || (host.reactiveInputSync && publicOwner) ? new Map(rendered) : rendered;
    if (captureInRender || (host.reactiveInputSync && publicOwner)) {
      for (const input of ir.props) {
        const value = inputReads.get(input.id);
        if (value) partRelSyncEnv.set(input.id, value);
      }
    }
    const keyFns: string[] = [];
    const keyValue = (key: string | { fn: string }): ts.Expression => {
      if (typeof key === 'string') return f.createStringLiteral(key);
      keyFns.push(key.fn);
      return read(key.fn, partRelSyncEnv);
    };
    const ownKeyExpr = ownParts.length ? keyValue(ownParts[0]!.key) : f.createVoidZero();
    const factExprs = relations.map((rel) => {
      const mode = f.createStringLiteral(rel.mode ?? 'append');
      const attribute =
        rel.key === 'activeDescendant'
          ? 'aria-activedescendant'
          : rel.key === 'labelledBy'
            ? 'aria-labelledby'
            : rel.key.startsWith('aria-')
              ? rel.key
              : `aria-${rel.key.toLowerCase()}`;
      const target = rel.target;
      if (
        typeof target === 'object' &&
        target !== null &&
        'kind' in target &&
        target.kind === 'part'
      ) {
        return f.createObjectLiteralExpression([
          property('kind', f.createStringLiteral('part')),
          property('family', f.createStringLiteral(target.family)),
          property('attribute', f.createStringLiteral(attribute)),
          property('role', f.createStringLiteral(String(target.role))),
          property('targetKey', keyValue(target.key as string | { fn: string })),
          property('mode', mode),
        ]);
      }
      return f.createObjectLiteralExpression([
        property('kind', f.createStringLiteral('id')),
        property('attribute', f.createStringLiteral(attribute)),
        property('targetId', keyValue(target as string | { fn: string })),
        property('mode', mode),
      ]);
    });
    const deps = [
      ...(ownParts.length ? [ownKeyExpr] : []),
      ...relations.map((rel) => {
        const target = rel.target;
        if (
          typeof target === 'object' &&
          target !== null &&
          'kind' in target &&
          target.kind === 'part'
        )
          return keyValue(target.key as string | { fn: string });
        return keyValue(target as string | { fn: string });
      }),
    ];
    const onRender = keyFns.some((fn) =>
      [...(info.behaviors.get(fn)?.reads ?? [])].some((dep) => info.writtenFields.has(dep))
    );
    body.push(
      host.stable(
        partRelationsName,
        call(id(imports.add(module, 'createAccessiblePartRelations')), [])
      ),
      ...host.sync(
        deps,
        arrow(
          call(member(controller, 'sync'), [ownKeyExpr, f.createArrayLiteralExpression(factExprs)])
        ),
        onRender
      )
    );
  }
  if (label) {
    if (!host.sync)
      reject(
        'host-lowering',
        label.source,
        `${unit.description.name} host binding has no sync realization for control-label.`,
        [ir.id]
      );
    const participant = id(names.take('$labelParticipant')),
      module = '@proto.ui/compiler/support/control-label',
      associations = host.input({
        name: 'instanceAssociations',
        type: f.createTypeReferenceNode(
          imports.add(module, 'InstanceAssociations', 'InstanceAssociations', true)
        ),
        optional: true,
      }),
      { naming, activation: activates } = info.controlLabel!,
      hasDynamicLabelOptions = typeof naming === 'object' || typeof activates === 'object';
    const labelOption = (option: typeof naming, env: Environment) =>
      typeof option === 'object' ? read(option.fn, env) : option ? f.createTrue() : f.createFalse();
    const labelNaming = (env: Environment) => labelOption(naming, env);
    const labelActivation = (env: Environment) => labelOption(activates, env);
    body.push(
      host.stable(participant.text, call(id(imports.add(module, 'createLabelParticipant')))),
      ...host.sync(
        [
          associations,
          f.createPropertyAccessChain(
            associations,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            'controlLabel'
          ),
        ],
        arrow(call(member(participant, 'update'), [associations]))
      )
    );
    if (hasDynamicLabelOptions) {
      const labelSyncEnv =
        captureInRender || (host.reactiveInputSync && publicOwner) ? new Map(rendered) : rendered;
      if (host.reactiveInputSync && publicOwner && admitsInputs) {
        for (const input of ir.props) {
          labelSyncEnv.set(
            input.id,
            member(call(member(publicOwner.expression, 'read')), input.name)
          );
        }
      } else if (captureInRender || (host.reactiveInputSync && publicOwner)) {
        for (const input of ir.props) {
          const value = inputReads.get(input.id);
          if (value) labelSyncEnv.set(input.id, value);
        }
      }
      const labelSyncOnRender = label.inputs.some((input) =>
        [...info.behaviors.get(input.fn)!.reads].some((dep) => info.writtenFields.has(dep))
      );
      body.push(
        ...host.sync(
          [labelNaming(labelSyncEnv), labelActivation(labelSyncEnv)],
          arrow(
            call(member(participant, 'sync'), [
              f.createObjectLiteralExpression([
                property('naming', labelNaming(labelSyncEnv)),
                property('activation', labelActivation(labelSyncEnv)),
              ]),
            ])
          ),
          labelSyncOnRender
        )
      );
    }
    const activation = label.callback
      ? (() => {
          const curScope = names.scope();
          const curName = curScope.take('cur'),
            sourceName = curScope.take('src'),
            withFocus = Boolean(focus && focusTarget);
          const guard = (): ts.Statement =>
            f.createIfStatement(
              publicOwner
                ? f.createLogicalOr(
                    f.createPrefixUnaryExpression(
                      ts.SyntaxKind.ExclamationToken,
                      call(id(curName))
                    ),
                    f.createPrefixUnaryExpression(
                      ts.SyntaxKind.ExclamationToken,
                      call(member(publicOwner.expression, 'active'))
                    )
                  )
                : f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, call(id(curName))),
              f.createReturnStatement()
            );
          const disabledGuard = (): ts.Statement | undefined =>
            rootDisabled.length
              ? f.createIfStatement(
                  rootDisabled
                    .map((fn) => read(fn, accepted))
                    .reduce((left, right) => f.createLogicalOr(left, right)),
                  f.createReturnStatement()
                )
              : undefined;
          const needsCurrent = Boolean(
            publicOwner && rootDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
          );
          const guards: ts.Statement[] = [guard()];
          if (needsCurrent)
            guards.push(
              variable(current, call(member(publicOwner!.expression, 'read')), undefined, withFocus)
            );
          const initialDisabled = disabledGuard();
          if (initialDisabled) guards.push(initialDisabled);
          if (withFocus) {
            guards.push(
              exprStmt(
                call(member(focusTarget!, 'focusSelf'), [
                  f.createObjectLiteralExpression(
                    [
                      property(
                        'reason',
                        f.createConditionalExpression(
                          f.createBinaryExpression(
                            id(sourceName),
                            ts.SyntaxKind.EqualsEqualsEqualsToken,
                            f.createStringLiteral('pointer')
                          ),
                          undefined,
                          f.createStringLiteral('pointer'),
                          undefined,
                          f.createStringLiteral('programmatic')
                        )
                      ),
                    ],
                    true
                  ),
                ])
              )
            );
            guards.push(guard());
            if (needsCurrent)
              guards.push(
                exprStmt(
                  f.createAssignment(id(current), call(member(publicOwner!.expression, 'read')))
                )
              );
            const recheckedDisabled = disabledGuard();
            if (recheckedDisabled) guards.push(recheckedDisabled);
          }
          guards.push(
            exprStmt(call(actions('observeNativeAction'), [invoke(label.callback!, [], accepted)]))
          );
          return functionArrow(
            withFocus ? [param(curName), param(sourceName)] : [param(curName)],
            block(guards)
          );
        })()
      : undefined;
    const labelAttachEnv = hasDynamicLabelOptions && captureInRender ? new Map(live) : live;
    if (hasDynamicLabelOptions && captureInRender) {
      for (const input of ir.props) {
        const value = inputReads.get(input.id);
        if (value) labelAttachEnv.set(input.id, value);
      }
    }
    const attachArgs: ts.Expression[] = [
      id(root),
      id(signal),
      f.createObjectLiteralExpression([
        property('naming', labelNaming(labelAttachEnv)),
        property('activation', labelActivation(labelAttachEnv)),
      ]),
    ];
    if (activation) attachArgs.push(activation);
    else if (triggerRoute) attachArgs.push(id('undefined'));
    if (triggerRoute) attachArgs.push(triggerRoute);
    viewGroups.push(exprStmt(call(member(participant, 'attach'), attachArgs)));
  }
  {
    // Only an instance owner has creation or unmount behaviors.
    const created = ir.created.map((key) =>
      exprStmt(call(actions('observeNativeAction'), [call(id(fnNames.get(key)!))]))
    );
    const cleanup =
      ir.unmounted?.map((key) => call(id(fnNames.get(key)!), [actions('dispatchViewCleanup')])) ??
      [];
    const deferDetach = Boolean(
      cleanup.length ||
      focus ||
      scroll ||
      material ||
      overlay ||
      windowCap ||
      ir.capabilities.some(
        (cap) =>
          cap.kind === 'preferences' ||
          cap.kind === 'geometry' ||
          cap.kind === 'hitParticipation' ||
          cap.kind === 'presence' ||
          cap.kind === 'positioning' ||
          cap.kind === 'focusScope' ||
          cap.kind === 'axis'
      )
    );
    const bind =
      viewGroups.length || cleanup.length
        ? {
            name: names.take('$bindView'),
            cleanup: cleanup.length > 0,
            ...(deferDetach ? { deferDetach: true } : {}),
            initializer: call(
              id(
                imports.add(
                  '@proto.ui/compiler/support/elements',
                  cleanup.length && host.reattachableRoot
                    ? 'bindReattachableViewEpoch'
                    : 'bindViewEpoch'
                )
              ),
              [
                viewGroups.length
                  ? functionArrow([param(root), param(signal)], block(viewGroups))
                  : id('undefined'),
                ...(cleanup.length
                  ? [
                      arrow(
                        call(
                          actions(
                            cleanup.length === 1 ? 'observeCallback' : 'observeNativeActions'
                          ),
                          cleanup
                        )
                      ),
                    ]
                  : []),
              ]
            ),
          }
        : undefined;
    if (bind || created.length || retire.length) lifecycle = { bind, created, retire };
  }
  if (scroll && scrollGeometryName && scrollRevisionName) {
    const geometry = id(scrollGeometryName),
      revision = id(scrollRevisionName),
      effects = host.geometryEffects,
      dynamicRevision = host.dynamicGeometryRevision === true;
    if (!effects)
      reject(
        'host-lowering',
        scroll.source,
        `${unit.description.name} host binding has no geometry view effects for scroll.`,
        [ir.id]
      );
    const effectRendered = dynamicRevision ? new Map(rendered) : rendered;
    if (dynamicRevision && publicOwner)
      for (const input of ir.props) {
        const value = admitsInputs
          ? member(call(member(publicOwner.expression, 'read')), input.name)
          : inputReads.get(input.id);
        if (value) effectRendered.set(input.id, value);
      }
    const renderedValues = () => scroll.inputs.map((input) => invoke(input.fn, [], effectRendered));
    const revisionValue = () => call(member(geometry, 'revisionFor'), renderedValues());
    body.push(
      variable(scrollRevisionName, revisionValue(), undefined, dynamicRevision),
      ...effects({
        beforePaint: [
          ...(dynamicRevision ? [exprStmt(f.createAssignment(revision, revisionValue()))] : []),
          exprStmt(call(member(geometry, 'publishInputs'), renderedValues())),
        ],
        afterLayout: [
          exprStmt(call(member(geometry, 'commit'), [revision])),
          ...(windowCap && windowName && windowRequestName && windowRenderItem
            ? [
                exprStmt(
                  call(member(id(windowName), 'commitDOM'), [
                    id(windowRequestName),
                    call(id('Boolean'), [windowRenderItem]),
                  ])
                ),
              ]
            : []),
        ],
      })
    );
  }
  const lowerStyleRuleClassName = (
    nodeStyle: string | undefined,
    rules: readonly CapabilityUse<'style-rule'>[]
  ): ts.Expression => {
    const style = trivialPureValue(functions.get(nodeStyle ?? ''));
    const input = (rule: CapabilityUse<'style-rule'>, name: string) =>
      read(rule.inputs.find((item) => item.name === name)!.fn);
    const tokens = rules.length
      ? member(
          call(id(imports.add('@proto.ui/compiler/support/traits', 'mergeTwTokensV0')), [
            f.createArrayLiteralExpression([
              ...(nodeStyle ? [f.createSpreadElement(read(nodeStyle))] : []),
              ...rules.map((rule) =>
                f.createSpreadElement(
                  f.createParenthesizedExpression(
                    f.createConditionalExpression(
                      input(rule, 'when'),
                      undefined,
                      input(rule, 'style'),
                      undefined,
                      f.createArrayLiteralExpression()
                    )
                  )
                )
              ),
            ]),
          ]),
          'tokens'
        )
      : read(nodeStyle!);
    return !rules.length && style?.kind === 'lit' && style.value.kind === 'tokens'
      ? f.createStringLiteral(style.value.values.join(' '))
      : call(member(tokens, 'join'), [f.createStringLiteral(' ')]);
  };
  const lowerRootA11yAttributes = (): [string, ts.Expression][] => {
    const out: [string, ts.Expression][] = [];
    for (const { name, text, fn, mode } of rootA11yFacts(accessible, ir.behaviors)) {
      let expr: ts.Expression;
      if (!fn) {
        expr = f.createStringLiteral(text!);
      } else if (mode === 'bool') {
        expr = f.createConditionalExpression(
          read(fn),
          undefined,
          f.createStringLiteral('true'),
          undefined,
          f.createStringLiteral('false')
        );
      } else if (mode === 'nonempty-text') {
        const v = id('v');
        expr = call(
          f.createParenthesizedExpression(
            f.createArrowFunction(
              undefined,
              undefined,
              [param('v', f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword))],
              undefined,
              undefined,
              f.createConditionalExpression(
                f.createBinaryExpression(
                  v,
                  ts.SyntaxKind.ExclamationEqualsEqualsToken,
                  f.createStringLiteral('')
                ),
                undefined,
                v,
                undefined,
                id('undefined')
              )
            )
          ),
          [read(fn)]
        );
      } else if (mode === 'finite-number') {
        const v = id('v');
        expr = call(
          f.createParenthesizedExpression(
            f.createArrowFunction(
              undefined,
              undefined,
              [param('v', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))],
              undefined,
              undefined,
              f.createConditionalExpression(
                call(member(id('Number'), 'isFinite'), [v]),
                undefined,
                v,
                undefined,
                id('undefined')
              )
            )
          ),
          [read(fn)]
        );
      } else if (mode === 'table-count' || mode === 'positive-int') {
        const v = id('v');
        const isInt = call(member(id('Number'), 'isSafeInteger'), [v]);
        const positive = f.createBinaryExpression(
          v,
          ts.SyntaxKind.GreaterThanToken,
          f.createNumericLiteral(0)
        );
        const inRange =
          mode === 'table-count'
            ? f.createParenthesizedExpression(
                f.createBinaryExpression(
                  positive,
                  ts.SyntaxKind.BarBarToken,
                  f.createBinaryExpression(
                    v,
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    f.createPrefixUnaryExpression(
                      ts.SyntaxKind.MinusToken,
                      f.createNumericLiteral(1)
                    )
                  )
                )
              )
            : positive;
        expr = call(
          f.createParenthesizedExpression(
            f.createArrowFunction(
              undefined,
              undefined,
              [param('v', f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword))],
              undefined,
              undefined,
              f.createConditionalExpression(
                f.createBinaryExpression(isInt, ts.SyntaxKind.AmpersandAmpersandToken, inRange),
                undefined,
                v,
                undefined,
                id('undefined')
              )
            )
          ),
          [read(fn)]
        );
      } else {
        expr = read(fn);
      }
      out.push([name, expr]);
    }
    return out;
  };
  const view = (node: ViewNode): ts.Expression =>
    withOrigin(
      lowerViewNode(node),
      node.source,
      node.kind === 'element' || node.kind === 'svg' ? node.tag : node.kind
    );
  const lowerViewNode = (node: ViewNode): ts.Expression => {
    if (node.kind === 'text') return read(node.value);
    if (node.kind === 'slot') {
      if (node === ir.view) {
        const slotAttrs: [string, ts.Expression][] = [];
        const rules = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
        if (rules.length) {
          slotAttrs.push(['className', lowerStyleRuleClassName(undefined, rules)]);
        }
        if (!hasTriggerChild) {
          slotAttrs.push(...lowerRootA11yAttributes());
        }
        if (slotAttrs.length) return host.slot(slotAttrs);
      }
      return host.slot();
    }
    if (node.kind === 'child') {
      const name = componentNames.get(node.component);
      const key = staticChildKey(trivialPureValue(functions.get(node.key)));
      if (!name) throw new TypeError('Expected an admitted native keyed child.');
      const childBody = childBodies.get(node.component);
      if (!childBody) throw new TypeError('Expected an admitted native keyed child.');
      const props = node.props.map((prop): [string, ts.Expression] => {
        const input = childBody.props.find((candidate) => candidate.name === prop.name);
        if (!input) throw new TypeError(`Expected an admitted child prop ${prop.name}.`);
        const value = read(prop.fn);
        return [
          prop.name,
          input.options?.length
            ? f.createAsExpression(
                f.createParenthesizedExpression(value),
                f.createUnionTypeNode(input.options.map(textType))
              )
            : value,
        ];
      });
      if (unit.bodies.get(node.component)?.rendersWindow) {
        if (!windowRenderItem) throw new TypeError('Expected an admitted window renderer prop.');
        props.push(['renderItem', windowRenderItem]);
      }
      if (
        hasTrigger &&
        triggerRoute &&
        childBody.capabilities.some((cap) => cap.kind === 'trigger')
      )
        props.push(['puiTriggerParent', triggerRoute]);
      if (key !== undefined && host.keyedChild) return host.keyedChild(id(name), key, props);
      if (!node.props.length && host.keyedChild)
        return host.keyedChild(id(name), key ?? read(node.key));
      if (!host.child) throw new TypeError('Expected an admitted native keyed child.');
      return host.child(id(name), read(node.key), props);
    }
    if (node.kind === 'geometry-choice') {
      const selector = names.take('geometry');
      const cases: ts.CaseOrDefaultClause[] = node.cases.map((arm) =>
        f.createCaseClause(f.createStringLiteral(arm.key), [
          f.createReturnStatement(f.createArrayLiteralExpression(arm.children.map(view))),
        ])
      );
      cases.push(
        f.createDefaultClause([f.createReturnStatement(f.createArrayLiteralExpression())])
      );
      return call(
        f.createArrowFunction(
          undefined,
          undefined,
          [param(selector, typeOf('text'))],
          undefined,
          undefined,
          block([f.createSwitchStatement(id(selector), f.createCaseBlock(cases))])
        ),
        [read(node.selector)]
      );
    }
    const attributes: [string, ts.Expression][] = [];
    if (node === ir.view && lifecycle?.bind) {
      const epoch = id(lifecycle.bind.name);
      attributes.push([
        'ref',
        lifecycle.bind.cleanup ? (host.reattachableRoot?.(epoch) ?? epoch) : epoch,
      ]);
    }
    if (node.kind === 'svg')
      attributes.push(
        ...node.attributes.map((attr): [string, ts.Expression] => [attr.name, read(attr.fn)])
      );
    else {
      if (node.tag === 'button') attributes.push(['type', f.createStringLiteral('button')]);
      if (node === ir.view && nativeInputType)
        attributes.push(['type', f.createStringLiteral(nativeInputType)]);
      if (
        node === ir.view &&
        nativeControlTag === 'textarea' &&
        host.textareaDefaultValue &&
        nativeCap
      ) {
        const defaultValueInput = nativeCap.inputs.find((input) => input.name === 'defaultValue');
        if (defaultValueInput)
          attributes.push(['defaultValue', read(defaultValueInput.fn, rendered)]);
      }
      // Rules contribute to the root in authored order; a withdrawn rule restores earlier tokens.
      const rules =
        node === ir.view ? ir.capabilities.filter((cap) => cap.kind === 'style-rule') : [];
      if (node.style || rules.length) {
        attributes.push(['className', lowerStyleRuleClassName(node.style, rules)]);
      }
      if (node === ir.view && publicAppearance)
        attributes.push([
          'style',
          f.createCallChain(
            publicAppearance,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            undefined,
            [
              call(member(id('Object'), 'freeze'), [
                f.createObjectLiteralExpression(
                  ir.projections.map((item) => property(item.name, invoke(item.fn, [], rendered))),
                  true
                ),
              ]),
            ]
          ),
        ]);
      if (node.disabled) attributes.push(['disabled', read(node.disabled)]);
      if (node.tabIndex) attributes.push(['tabIndex', read(node.tabIndex)]);
      else if (node === ir.view && focus && node.tag !== 'button' && !hasTriggerChild) {
        const focusDisabled = capInputFn(focus, 'disabled');
        const disabled = [node.disabled, focusDisabled]
          .filter((fn): fn is string => fn !== undefined)
          .map((fn) => read(fn))
          .filter((expr) => expr.kind !== ts.SyntaxKind.FalseKeyword);
        attributes.push([
          'tabIndex',
          disabled.some((expr) => expr.kind === ts.SyntaxKind.TrueKeyword)
            ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(1))
            : disabled.length
              ? f.createConditionalExpression(
                  disabled.reduce((left, right) => f.createLogicalOr(left, right)),
                  undefined,
                  f.createPrefixUnaryExpression(
                    ts.SyntaxKind.MinusToken,
                    f.createNumericLiteral(1)
                  ),
                  undefined,
                  f.createNumericLiteral(0)
                )
              : f.createNumericLiteral(0),
        ]);
      } else if (
        node === ir.view &&
        focus &&
        node.tag === 'button' &&
        !hasTriggerChild &&
        capInputFn(focus, 'disabled')
      )
        attributes.push([
          'tabIndex',
          f.createConditionalExpression(
            read(capInputFn(focus, 'disabled')!),
            undefined,
            f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(1)),
            undefined,
            f.createNumericLiteral(0)
          ),
        ]);
      if (node === ir.view && !hasTriggerChild) attributes.push(...lowerRootA11yAttributes());
      const action = node.activate ?? (node === ir.view ? click?.fn : undefined);
      if (action) {
        const steps: ts.Statement[] = [];
        if (host.inactive)
          steps.push(f.createIfStatement(host.inactive, f.createReturnStatement()));
        if (publicOwner)
          steps.push(
            f.createIfStatement(
              f.createPrefixUnaryExpression(
                ts.SyntaxKind.ExclamationToken,
                call(member(publicOwner.expression, 'active'))
              ),
              f.createReturnStatement()
            )
          );
        if (node.disabled) {
          if (publicOwner && info.behaviors.get(node.disabled)!.readsInputs)
            steps.push(variable(current, call(member(publicOwner.expression, 'read'))));
          steps.push(f.createIfStatement(read(node.disabled, accepted), f.createReturnStatement()));
        }
        const dispatch = invoke(action, [], live);
        steps.push(
          withOrigin(
            exprStmt(publicOwner ? call(actions('observeNativeAction'), [dispatch]) : dispatch),
            node.source,
            functions.get(action)?.binding.name
          )
        );
        attributes.push(['onClick', arrow(block(steps))]);
      }
    }
    let children = node.children.map((child) =>
      child.kind === 'geometry-choice' || (child.kind === 'slot' && host.flattenSlots)
        ? f.createSpreadElement(view(child))
        : view(child)
    );
    if (
      node === ir.view &&
      windowCap &&
      windowName &&
      windowRenderRequestName &&
      windowRenderItem
    ) {
      if (host.windowTrack) {
        children = [host.windowTrack(id(windowName), windowRenderItem)];
      } else {
        const k = names.scope().take('$k');
        const i = names.scope().take('$i');
        const request = id(windowRenderRequestName);
        const itemView = host.windowItem
          ? host.windowItem(windowRenderItem, id(k))
          : f.createCallChain(
              windowRenderItem,
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              [id(k)]
            );
        const row = host.element(
          'div',
          false,
          [
            ['key', id(k)],
            ['data-window-key', id(k)],
            [
              'style',
              call(member(id(windowName), 'rowStyle'), [
                f.createBinaryExpression(member(request, 'start'), ts.SyntaxKind.PlusToken, id(i)),
              ]),
            ],
          ],
          [host.flattenSlots ? f.createSpreadElement(itemView) : itemView]
        );
        const trackChildren = f.createConditionalExpression(
          request,
          undefined,
          call(member(member(request, 'keys'), 'map'), [functionArrow([param(k), param(i)], row)]),
          undefined,
          f.createArrayLiteralExpression([])
        );
        const track = host.element(
          'div',
          false,
          [['style', member(id(windowName), 'trackStyle')]],
          [host.flattenSlots ? f.createSpreadElement(trackChildren) : trackChildren]
        );
        children = [track];
      }
    }
    return host.element(
      node === ir.view && nativeControlTag ? nativeControlTag : node.tag,
      node.kind === 'svg',
      attributes,
      node === ir.view && presenceGate && children.length
        ? [
            f.createSpreadElement(
              f.createParenthesizedExpression(
                f.createConditionalExpression(
                  presenceGate,
                  undefined,
                  f.createArrayLiteralExpression(children),
                  undefined,
                  f.createArrayLiteralExpression([])
                )
              )
            ),
          ]
        : node === ir.view && overlayOpen && children.length
          ? [
              f.createSpreadElement(
                f.createParenthesizedExpression(
                  f.createConditionalExpression(
                    overlayOpen(),
                    undefined,
                    f.createArrayLiteralExpression(children),
                    undefined,
                    f.createArrayLiteralExpression([])
                  )
                )
              ),
            ]
          : children
    );
  };
  let wrappedView = view(ir.view);
  if (overlayWrap) wrappedView = overlayWrap(wrappedView);
  for (const [index, provide] of [...ir.provides.entries()].toReversed()) {
    const key = contextKeys.get(provide.key)!,
      reads = providerReads[index]!,
      currentValue = read(provide.fn, accepted),
      reader =
        publicOwner && info.behaviors.get(provide.fn)!.readsInputs
          ? arrow(
              block([
                variable(
                  current,
                  host.contextInputs?.() ?? call(member(publicOwner.expression, 'read'))
                ),
                f.createReturnStatement(currentValue),
              ])
            )
          : arrow(currentValue);
    const provider = host.contextProvide(key, read(provide.fn), reader, {
      index,
      inputs: ir.props.flatMap((input) => (reads.has(input.id) ? [input.name] : [])),
      contexts: ir.consumes.flatMap((item, at) => (reads.has(item.binding.id) ? [at] : [])),
    });
    body.push(...provider.setup);
    wrappedView = provider.wrap(wrappedView);
  }
  if (host.anatomy) {
    for (const claim of claims) {
      if (claim.role === 'root') {
        wrappedView = host.anatomy.provide(
          claim.family.channel,
          member(id(claim.partName), 'domain'),
          wrappedView
        );
      }
    }
  }
  const scrollRenderReads = scroll
    ? scroll.inputs
        .filter((input) => {
          const facts = info.behaviors.get(input.fn)!;
          return [...facts.reads].some(
            (dep) => info.writtenFields.has(dep) || ir.consumes.some((c) => c.binding.id === dep)
          );
        })
        .map((input) => exprStmt(f.createVoidExpression(invoke(input.fn, [], rendered))))
    : [];
  const materialRenderReads =
    material && host.reactiveInputSync
      ? [
          ...materialRules.flatMap((rule) => {
            const when = capInputFn(rule, 'when');
            if (!when) return [];
            const facts = info.behaviors.get(when)!;
            return [...facts.reads].some(
              (dep) => info.writtenFields.has(dep) || ir.consumes.some((c) => c.binding.id === dep)
            )
              ? [exprStmt(f.createVoidExpression(read(when, rendered)))]
              : [];
          }),
          ...(preferenceSourceRaw ? [exprStmt(f.createVoidExpression(preferenceSourceRaw))] : []),
          ...(materialProviderRaw ? [exprStmt(f.createVoidExpression(materialProviderRaw))] : []),
        ]
      : [];
  const renderSetup = [
    ...(liveHostInputs && publicOwner
      ? [variable(renderInputs, call(member(publicOwner.expression, 'read')))]
      : captureInRender
        ? inputs
        : []),
    ...scrollRenderReads,
    ...materialRenderReads,
    ...(windowCap &&
    windowName &&
    windowRequestName &&
    windowRenderRequestName &&
    host.dynamicGeometryRevision
      ? [
          host.windowTrack
            ? exprStmt(f.createAssignment(id(windowRequestName), member(id(windowName), 'request')))
            : variable(
                windowRenderRequestName,
                f.createAssignment(id(windowRequestName), member(id(windowName), 'request'))
              ),
        ]
      : []),
    ...(ir.view.kind === 'slot' && publicAppearance && !fixed.length && !trustedHostTypes
      ? [exprStmt(publicAppearance)]
      : []),
  ];
  if (windowCap && windowName && windowRequestName)
    body.push(
      variable(
        windowRequestName,
        member(id(windowName), 'request'),
        undefined,
        host.dynamicGeometryRevision === true
      )
    );
  const result = !renderSetup.length
    ? wrappedView
    : (host.render?.(renderSetup, wrappedView) ??
      call(arrow(block([...renderSetup, f.createReturnStatement(wrappedView)]))));
  const components = host.module(body, result, ir.view.kind === 'slot', publicHandle, lifecycle);
  if (components.length > 0) withOrigin(components[0]!, ir.source, publicName);
  const exports = f.createExportDeclaration(
    undefined,
    false,
    f.createNamedExports([
      f.createExportSpecifier(
        false,
        localName === publicName ? undefined : id(localName),
        id(publicName)
      ),
    ])
  );
  return [...declarations, ...components, exports];
}
