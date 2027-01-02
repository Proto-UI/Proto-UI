/** Shared types, AST shorthands, and body-lowering context for the local TypeScript backend. */
import ts from 'typescript';
import {
  type AnatomyFamilyIR,
  type AnatomyRole,
  type Behavior,
  type Binding,
  type CapabilityUse,
  type ComponentBody,
  type ContextKeyIR,
  type inputShape,
  type PartSubscription,
  type ValueType,
  trivialPureValue,
} from '../../ir.ts';
import type { buttonCommit } from '../../middle/body-facts.ts';
import type { BodyAnalysis, LoweredUnit } from '../../middle.ts';
import type { ReservedHostProp } from '../../target-description.ts';
import type { ImportBag, NameAllocator } from '../names.ts';
import { factory as f } from '../typescript-ast.ts';
import type { DataContext } from '../typescript-data.ts';
import type { SharedFunctions } from '../../shared-functions.ts';
import type { bindTaskExterns } from '../typescript-extern.ts';
import type { domInputGroups } from '../typescript-input.ts';

export const capInputFn = (cap: CapabilityUse | undefined, name: string): string | undefined =>
  cap?.inputs.find((i) => i.name === name)?.fn;

/** Shared TypeScript support types. A caller renderer has a host-specific signature instead. */
export const TRAIT_PROP_TYPES = {
  instanceAssociations: ['control-label', 'InstanceAssociations'],
  puiTriggerParent: ['traits', 'TriggerRoute'],
  preferenceSource: ['preferences', 'WebPreferenceSource'],
  materialProvider: ['material', 'MaterialHostProvider'],
} as const satisfies Record<
  Exclude<ReservedHostProp, 'renderItem' | 'className'>,
  readonly [string, string]
>;
export type TraitProp = keyof typeof TRAIT_PROP_TYPES;

export const exprStmt = (value: ts.Expression) => f.createExpressionStatement(value);
export const arrow = (value: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, value);
export const functionArrow = (
  parameters: readonly ts.ParameterDeclaration[],
  value: ts.Expression | ts.Block
) => f.createArrowFunction(undefined, undefined, parameters, undefined, undefined, value);

/** The type of the inputs that a view has drawn. */
export function unknownList(): ts.TypeNode {
  return f.createTypeOperatorNode(
    ts.SyntaxKind.ReadonlyKeyword,
    f.createArrayTypeNode(f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword))
  );
}

export function staticChildKey(key: ReturnType<typeof trivialPureValue>): string | undefined {
  return key?.kind === 'lit' && key.value.kind === 'text' ? key.value.value : undefined;
}

/** Bind a storage place once; the language backend owns the initializer and action. */
export interface LocalStorage {
  live: ts.Expression;
  rendered: ts.Expression;
  /** The accepted value before the host selected the current inputs. */
  previous?: ts.Expression;
  initialize(value: ts.Expression): readonly ts.Statement[];
  write(value: ts.Expression): readonly ts.Statement[];
}

/** What a host needs to declare a Context key or an anatomy family of a module. */
export interface DeclarationContext {
  names: NameAllocator;
  imports: ImportBag;
  /** Module statements of the host's keys and families, in declaration order. */
  declarations: ts.Statement[];
}

/** The value of a key, in parts. Each is lowered when a host asks, because lowering one adds
 * its types and helpers to the module. */
export interface ContextValue {
  type(): ts.TypeNode;
  check(): ts.Expression;
  same(): ts.Expression;
}

/** The host's native identity for keys and families. `imported` names one that another
 * module declares, so nothing is declared here. */
export interface DeclarationHost {
  contextKey(key: ContextKeyIR, value: ContextValue, imported?: string): ts.Expression;
  family(table: string, channel: string, imported?: boolean): ts.Expression;
}

export type DeclarationBinding = (context: DeclarationContext) => DeclarationHost;

export interface LocalHostContext extends DeclarationContext {
  localName: string;
  authoredName: string;
  propsName: string;
  props: string;
  hasChildren: boolean;
  hasEvents: boolean;
  hasOwner: boolean;
  needsRetentionMarker: boolean;
  /** Authored teardown may synchronously write retained data during host retirement. */
  hasAuthoredRetirement: boolean;
  projectsInputs: boolean;
  providesInputs?: boolean;
  readonly hasFallback: boolean;
  trustedHostTypes: boolean;
  /**
   * The host may draw the root as a child of its element. Style tokens are an attribute, so the
   * class of that root belongs to the caller. A drawing keeps the class on its element, which is
   * the box that takes part in the layout.
   */
  callerClass: boolean;
  /** The root is a surface whose host writes inline style of its own. */
  scrolls?: boolean;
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
  /** A host may retire pending deliveries before releasing its view bindings. */
  readonly connectionEpoch?: ts.Expression;
  family: DeclarationHost['family'];
  bind(channel: ts.Expression, participant: ts.Expression, hint: string): readonly ts.Statement[];
  provide(channel: ts.Expression, domain: ts.Expression, view: ts.Expression): ts.Expression;
}

export interface NativeLifecycle {
  /** `cleanup`: detaching the view runs authored cleanup actions. */
  /** `deferDetach`: keep view bindings across synchronous DOM moves until retirement. */
  bind:
    | {
        name: string;
        initializer: ts.Expression;
        cleanup: boolean;
        mounted?: boolean;
        deferDetach?: boolean;
      }
    | undefined;
  created: readonly ts.Statement[];
  updated?: readonly ts.Statement[];
  beforeDispose?: readonly ts.Statement[];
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
    signal: ts.Expression,
    overlay: ts.Expression
  ): readonly ts.Statement[];
  wrap(view: ts.Expression, overlay: ts.Expression): ts.Expression;
}

/** Host render-commit phases that publish inputs before layout and commit after it. */
export interface NativeViewCommit {
  /** Trigger a render after a view-lifetime capability settles. */
  refresh?(): { setup: readonly ts.Statement[]; trigger: ts.Expression };
  /** `revision` is what a render draws, so the host reads it there and not in the commit.
   * `publish` runs before the DOM changes and `layout` when it has changed. */
  commit(
    publish: readonly ts.Statement[],
    layout: readonly ts.Statement[],
    revision?: { readonly name: string; readonly type: ts.TypeNode; render(): ts.Expression },
    livePublish?: readonly ts.Statement[]
  ): readonly ts.Statement[];
}

/** The input read at the start of each render. Without a name, nothing uses its value. */
export interface RenderInputs {
  readonly name?: string;
  readonly read: ts.Expression;
}

export interface LocalHost {
  input(spec: NativeInput): ts.Expression;
  /** Input callback (React) or instance-bound event delivery (Vue). */
  signal(
    spec: NativeSignal,
    component: string
  ): ts.Expression | ((args: readonly ts.Expression[]) => ts.Expression) | undefined;
  contextKey: DeclarationHost['contextKey'];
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
  /** A conditional child list, which a host may lower into its own DOM switch. */
  viewChoice?(
    condition: ts.Expression,
    whenTrue: readonly ts.Expression[],
    whenFalse: readonly ts.Expression[]
  ): ts.Expression;
  /** Native HTML boolean attribute value for a compiler-owned inert decoration. */
  decorationInert?(): ts.Expression;
  /** React resets an unmanaged textarea's defaultValue on every commit; pass the current input. */
  textareaDefaultValue?: boolean;
  flattenSlots?: boolean;
  /** Root ref for a view epoch with unmount cleanup, when the host's ref can detach and
   * reattach within one instance (React StrictMode, Activity). Such an epoch comes from
   * `bindReattachableViewEpoch`; instance end calls the epoch itself. */
  reattachableRoot?(epoch: ts.Identifier): ts.Expression;
  inactive?: ts.Expression;
  methodConnected?(): ts.Expression;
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
  portal?(retainClosedContent?: boolean): NativePortalView;
  viewCommit?: NativeViewCommit;
  /** Run `effect` before the first view binding and again after a dependency changes. */
  sync(
    dependencies: readonly ts.Expression[],
    effect: ts.Expression,
    onRender?: boolean
  ): readonly ts.Statement[];
  /** Merge an optional consumer class name with the authored root classes. */
  rootClassName?(styleClassName: ts.Expression | undefined): ts.Expression;
  styleProjection(type: ts.TypeNode, origin: string): ts.Expression;
  declarations?: () => readonly ts.Statement[];
  /** Scope per-render input reads around the view. Defaults to an immediately invoked closure. */
  render?(
    setup: readonly ts.Statement[],
    view: ts.Expression,
    inputs?: RenderInputs
  ): ts.Expression;
  /** Assemble only the native lifecycle/module shell around already compiled nodes. */
  module(
    body: readonly ts.Statement[],
    view: ts.Expression,
    rootSlot: boolean,
    handle?: LocalPublicHandle,
    lifecycle?: NativeLifecycle,
    /** The component has no input, handle or capability. If its root has no attribute either, a
     * host writes nothing and needs no support. */
    passThrough?: boolean
  ): readonly ts.Statement[];
}

export type LocalHostBinding = (context: LocalHostContext) => LocalHost;

export interface LocalPublicHandle {
  owner: ts.Expression;
  typeName: string;
  properties: readonly ts.ObjectLiteralElementLike[];
}

export interface ModuleAnatomyFamily {
  readonly family: AnatomyFamilyIR;
  readonly table: string;
  readonly channel: ts.Expression;
  readonly slot: string;
}

export interface BodyAnatomyClaim {
  readonly family: ModuleAnatomyFamily;
  readonly role: string;
  readonly roleSpec: AnatomyRole;
  readonly partName: string;
  readonly subs: readonly PartSubscription[];
}

export type Environment = Map<string, ts.Expression>;

export interface FieldEntry {
  readonly field: LoweredUnit['ir']['fields'][number];
  readonly storage: LocalStorage;
}

export interface PublicationCell {
  readonly storage: LocalStorage;
  readonly keys: readonly string[];
}

/** Attached with each view, then synced after each commit. */
export interface ViewFollower {
  publish?: ts.Identifier;
  attach(root: string, signal: string): readonly ts.Statement[];
  commit(): readonly ts.Statement[];
}

export interface LowerLocalBodyInput {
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
  hasOwnerLease: boolean;
  readonly hasFallback: boolean;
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
  /** Pure derived behaviors imported from a shared module instead of emitted locally. */
  readonly sharedFunctions?: SharedFunctions;
  /** The attribute that holds the style tokens of an element. */
  readonly styleKey: 'className' | 'data-pui-style';
}

/** Explicit shared lowering state replacing the former 4,000-line `lowerLocalBody` closure. */
export interface LowerBodyContext extends LowerLocalBodyInput {
  readonly publicOwner: LocalHost['publicOwner'] | undefined;
  readonly focus: CapabilityUse<'focus'> | undefined;
  readonly focusRovingCap: CapabilityUse<'focusRoving'> | undefined;
  readonly captureInRender: boolean;
  readonly scroll: CapabilityUse<'scroll'> | undefined;
  /** The surface with one axis whose facts are read, or that is moved. */
  readonly scrollSurface: ts.Identifier | undefined;
  readonly scrollGeometryName: string | undefined;
  readonly scrollRenderName: string | undefined;
  readonly windowCap: CapabilityUse<'window'> | undefined;
  readonly windowName: string | undefined;
  readonly windowRequestName: string | undefined;
  readonly windowRenderRequestName: string | undefined;
  readonly windowRenderItem: ts.Expression | undefined;
  windowRefresh: { trigger: ts.Expression } | undefined;

  readonly typeOf: (type: ValueType) => ts.TypeNode;
  inlinePublisher?: string;
  readonly support: (name: string) => ts.Identifier;
  readonly readValue: (
    type: ValueType,
    value: ts.Expression,
    origin: ts.Expression
  ) => ts.Expression;
  readonly actions: (name: string, typeOnly?: boolean) => ts.Identifier;
  readonly anatomySupport: (name: string, typeOnly?: boolean) => ts.Identifier;

  readonly functions: ReadonlyMap<string, Behavior>;
  readonly fnNames: ReadonlyMap<string, string>;
  readonly synchronousNames: ReadonlyMap<string, string>;
  currentView?: ts.Expression;
  readonly grouped: ReadonlySet<string>;
  readonly joined: readonly string[] | undefined;
  readonly dynamic: ReadonlyMap<string, readonly string[]>;
  readonly fixed: readonly LoweredUnit['ir']['props'][number][];
  readonly admitsInputs: boolean;
  readonly prevInput: ts.Identifier | undefined;
  readonly published: ts.Identifier | undefined;
  readonly inputObservers: readonly import('../../ir.ts').ChangeObserver[];
  readonly observedReads: ReadonlySet<string>;
  readonly providerReads: readonly ReadonlySet<string>[];

  // Populated by initInputsAndContexts
  fields: Map<string, FieldEntry>;
  inputs: ts.Statement[];
  inputReads: Map<string, ts.Expression>;
  controlledNames: Map<string, string>;
  inputPlaces: Map<string, ts.Expression>;
  hasTrigger: boolean;
  triggerParentKey: string | undefined;
  reservedProps: Map<string, ts.Expression>;
  material: CapabilityUse<'material'> | undefined;
  materialRules: CapabilityUse<'material-rule'>[];
  /** Capture the authored root class in the material revision before any host additions. */
  materialClassName?: (authored: ts.Expression | undefined) => ts.Expression | undefined;
  preferenceSourceRaw: ts.Expression | undefined;
  materialProviderRaw: ts.Expression | undefined;
  hasReservedInputs: boolean;
  liveHostInputs: boolean;
  renderInputs: string;
  signals: Map<string, (value: () => ts.Expression) => ts.Expression>;
  current: string;
  listeners: ts.PropertyAssignment[];
  readsListener: boolean;
  styleProjection: () => ts.Expression;
  contexts: Binding[];
  bindings: readonly Binding[];
  captured: (fn: string) => readonly Binding[];
  live: Environment;
  rendered: Environment;
  /** Every place a reference resolved to. An input record is declared only for its readers. */
  readonly resolved: Set<ts.Expression>;
  contextReads: ts.Statement[];
  sources: ts.PropertyAssignment[];
  observedValues: ts.PropertyAssignment[];
  observedContexts: Map<string, string>;
  watching: ts.PropertyAssignment[];
  logicalContexts: Environment;
  acceptedContexts: Map<string, (inputs: ts.Expression) => ts.Expression>;
  ownerInputs: (places: Environment) => ts.Expression;

  // Populated by initAnatomySetup
  claims: BodyAnatomyClaim[];
  bodyParts: Map<string, ts.Expression>;
  surfacesOf: (family: string, role: string) => ts.ArrowFunction;
  fnParts: (fnId: string) => readonly BodyAnatomyClaim[];
  anatomySetup: ts.Statement[];

  // Output statement accumulators
  readonly declarations: ts.Statement[];
  readonly body: ts.Statement[];
  readonly renderPreamble: ts.Statement[];
  readonly viewGroups: ts.Statement[];
  readonly retire: ts.Statement[];

  // Populated by emitStateAndPublicationCells
  initial: string;
  /** The first input read, and where the body has it. */
  initialRead: { readonly at: number; readonly read: ts.Expression } | undefined;
  reader: ts.Identifier | undefined;
  admitReader: ts.Identifier | undefined;
  cells: Map<string, PublicationCell>;
  inputKey: string;
  record: (
    keys: readonly string[],
    value: (key: string) => ts.Expression,
    inputs?: ts.Expression
  ) => ts.Expression;
  publish: (keys: readonly string[], values: ReadonlyMap<string, ts.Expression>) => ts.Statement[];

  // Shared body state across capability & view phases
  lifecycle: NativeLifecycle | undefined;
  accepted: Environment;
  triggerRoute: ts.Identifier | undefined;
  triggerChild: boolean;
  triggerLeaf: boolean;
  hasTriggerChild: boolean;
  focusTarget: ts.Identifier | undefined;
  targetAlignment?: ts.Identifier;
  focusRovingProvider: ts.Identifier | undefined;
  focusRovingMember: ts.Identifier | undefined;
  presenceProvider: ts.Identifier | undefined;
  publicHandle: LocalPublicHandle | undefined;
  publicAppearance: ts.Expression | undefined;
  presenceGate: ts.Expression | undefined;
  nativeCap: CapabilityUse | undefined;
  resetCmd: string | undefined;
  textResetCmd: string | undefined;
  textSelectCmd: string | undefined;
  nativeControlTag: string | undefined;
  nativeInputType: string | undefined;
  nativeRealization:
    | LoweredUnit['description']['realizations'][keyof LoweredUnit['description']['realizations']]
    | undefined;
  signal: string;
  root: string;
  overlay: CapabilityUse<'overlay'> | undefined;
  overlaySurface: ts.Identifier | undefined;
  overlayRefresh: ts.Expression | undefined;
  overlayRefreshSetup: readonly ts.Statement[] | undefined;
  overlayOpen: (() => ts.Expression) | undefined;
  overlayWrap: ((view: ts.Expression) => ts.Expression) | undefined;
  accessible: CapabilityUse<'accessible'> | undefined;
  label: CapabilityUse<'control-label'> | undefined;
  anatomyLabelName?: string;
  partRelationsName: string | undefined;
  rootDisabled: readonly string[];
}
