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
  type ComponentIR,
  type AnatomyRole,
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
import { sharedDeclaration, type SharedModules } from '../shared-declarations.ts';
import type { EsmExternBindings } from '../targets/extern-bindings.ts';
import { bindTaskExterns, moduleExports } from './typescript-extern.ts';
import {
  hasElementActivate,
  localModuleBlocker,
  ownsPublicInstance,
} from '../targets/typescript-admission.ts';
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
  const treeHiddenFn = capInputFn(acc, 'treeHidden');
  if (treeHiddenFn) out.push({ name: 'aria-hidden', fn: treeHiddenFn, mode: 'bool' });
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
  family: DeclarationHost['family'];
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
  styleProjection(type: ts.TypeNode, origin: string): ts.Expression;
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

function staticChildKey(key: ReturnType<typeof trivialPureValue>): string | undefined {
  return key?.kind === 'lit' && key.value.kind === 'text' ? key.value.value : undefined;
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

function moduleNames(reserved: readonly string[] = []): NameAllocator {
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
    ...reserved,
  ])
    names.take(name);
  return names;
}

function moduleData(ir: Pick<ComponentIR, 'types'>, names: NameAllocator, imports: ImportBag) {
  const data: DataContext = {
    ir,
    dataUsage: allocDataUsage(ir, names),
    needSameTokens: false,
    sameTokensName: names.take('sameTokens'),
  };
  const support = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  return {
    data,
    typeOf: (type: ValueType) => tsTypeNode(data, type),
    readValue: moduleValueReader(data, support),
  };
}

function contextValue(
  key: ContextKeyIR,
  { data, typeOf, readValue }: ReturnType<typeof moduleData>
): ContextValue {
  const closure = (parameters: readonly string[], body: ts.Expression) =>
    f.createArrowFunction(
      undefined,
      undefined,
      parameters.map((name) => param(name)),
      undefined,
      undefined,
      body
    );
  const origin = `Context ${JSON.stringify(key.debugName)}`;
  return {
    type: () => typeOf(key.binding.type),
    check: () =>
      closure(
        ['$contextValue'],
        readValue(key.binding.type, id('$contextValue'), f.createStringLiteral(origin))
      ),
    same: () =>
      closure(
        ['$contextLeft', '$contextRight'],
        lowerEquality(data, key.binding.type, id('$contextLeft'), id('$contextRight'), true)
      ),
  };
}

function familyNames(family: AnatomyFamilyIR): { parts: string; domain: string } {
  const base = family.debugName.replace(/[^a-zA-Z0-9_$]+/g, '_');
  const title = base ? `${base[0]!.toUpperCase()}${base.slice(1)}` : 'Family';
  return { parts: `${title}Parts`, domain: `${title}Domain` };
}

function partsInterface(
  family: AnatomyFamilyIR,
  table: string,
  typeOf: (type: ValueType) => ts.TypeNode,
  imports: ImportBag
): ts.Statement {
  return f.createInterfaceDeclaration(
    undefined,
    table,
    undefined,
    undefined,
    family.roles.map((role) =>
      readonlyField(
        role.name,
        f.createTypeLiteralNode([
          ...role.states.map((state) =>
            readonlyField(state.name, f.createFunctionTypeNode(undefined, [], typeOf(state.type)))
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
  );
}

/** Print the module that declares one Context key or anatomy family for its users. */
export function lowerSharedModule(
  ir: ComponentIR,
  declaration: string,
  bindHost: DeclarationBinding,
  fileExtension: string,
  reservedGlobals?: readonly string[]
): ts.SourceFile {
  const { types, key, family } = sharedDeclaration(ir, declaration);
  const names = moduleNames(reservedGlobals);
  const imports = new ImportBag(names);
  const declarations: ts.Statement[] = [];
  const host = bindHost({ names, imports, declarations });
  const module = moduleData({ types }, names, imports);
  if (key) host.contextKey(key, contextValue(key, module));
  else {
    const { parts, domain } = familyNames(family);
    const table = names.take(parts);
    const channel = names.take(domain);
    declarations.push(partsInterface(family, table, module.typeOf, imports));
    host.family(table, channel);
    const exported = (local: string, name: string, typeOnly: boolean) =>
      f.createExportSpecifier(typeOnly, local === name ? undefined : id(local), id(name));
    declarations.push(
      f.createExportDeclaration(
        undefined,
        false,
        f.createNamedExports([exported(channel, domain, false), exported(table, parts, true)])
      )
    );
  }
  return sourceFile(
    [...imports.declarations(), ...declarations, ...lowerDataDeclarations(module.data)],
    `${key?.binding.name ?? family!.debugName}${fileExtension}`
  );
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
    reservedGlobals?: readonly string[];
    shared?: SharedModules;
  } = {}
): ts.SourceFile {
  const ir = unit.ir;
  const blocker = localModuleBlocker(unit);
  if (blocker)
    reject(
      'host-lowering',
      ir.source,
      `The ${unit.target} target does not lower this component yet: ${blocker}.`,
      [ir.id]
    );
  const names = moduleNames(options.reservedGlobals);
  const imports = new ImportBag(names);
  const declarations: ts.Statement[] = [];
  const claim = moduleExports(unit);
  const componentBodies = [ir, ...ir.components];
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
      capabilityOf(body.capabilities, 'scroll') ||
      // The native click of a drag would still commit the press.
      capabilityOf(body.capabilities, 'axis')?.policies?.activation === 'directional'
        ? undefined
        : buttonCommit(component);
    const inputGroups = !click && body.connections ? domInputGroups(body.connections) : undefined;
    if (inputGroups && inputGroups.size !== body.connections?.length) names.take('globalThis');

    // Reserve exported bindings before allocating module keys or private locals.
    const resetCmd = capabilityOf(body.capabilities, 'file-picker')?.meta?.reset;
    const textResetCmd = capabilityOf(body.capabilities, 'text-control')?.meta?.reset;
    const focusCap = capabilityOf(body.capabilities, 'focus');
    const focusCmd = focusCap?.meta?.command;
    const blurCmd = focusCap?.meta?.blurCommand;
    const hasHandle = Boolean(
      body.projections.length ||
      body.actions.length ||
      resetCmd ||
      textResetCmd ||
      focusCmd ||
      blurCmd
    );
    const propsName = names.take(`${publicName}Props`);
    const handleTypeName = hasHandle ? names.take(`${publicName}Handle`) : '';
    const projectionName = hasHandle ? names.take(`${publicName}Projection`) : '';
    const localName = names.take((body === ir ? options.localName : undefined) ?? publicName);
    const hasChildren = hasSlot(body.view);
    const props = names.take(
      hasChildren || body.props.length || info.reservedProps.length ? 'props' : '_props'
    );
    const isPublicModule = ownsPublicInstance(unit, body);
    const host = bindHost({
      names,
      imports,
      declarations,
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
    throw new TypeError('A material root needs a host that commits its view.');
  const root = components[0]!;
  const { data, typeOf, readValue } = moduleData(ir, names, imports);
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
    const module = options.shared?.get(key.binding.id);
    contextKeys.set(
      key.binding.id,
      root.host.contextKey(
        key,
        contextValue(key, { data, typeOf, readValue }),
        module && imports.add(module, key.binding.name)
      )
    );
  }
  const anatomyFamilies = new Map<string, ModuleAnatomyFamily>();
  const anatomyDeclarations: ts.Statement[] = [];
  for (const family of ir.families ?? []) {
    if (!root.host.anatomy) throw new TypeError('Expected an admitted native anatomy host.');
    const module = options.shared?.get(family.id);
    const { parts, domain } = familyNames(family);
    const table = module ? imports.add(module, parts, parts, true) : names.take(parts);
    const channelName = module ? imports.add(module, domain) : names.take(domain);
    const slot = `part_${family.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const channel = root.host.anatomy.family(table, channelName, module !== undefined);
    if (!module) anatomyDeclarations.push(partsInterface(family, table, typeOf, imports));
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
      ...declarations,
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
            defaultFactory:
              input.default.kind === 'tokens' ||
              input.default.kind === 'texts' ||
              input.default.kind === 'numbers',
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
  const styleProjection = () =>
    host.styleProjection(
      f.createTypeReferenceNode(projectionName),
      `${publicName}.styleProjection`
    );
  if (fixed.length && ir.projections.length)
    listeners.push(property('styleProjection', styleProjection()));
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
  /** Reads the connected elements that hold one role of a family this body has joined. */
  const surfacesOf = (family: string, role: string) => {
    const domain = member(bodyParts.get(family)!, 'domain');
    return arrow(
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
    );
  };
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
  const textResetCmd = capabilityOf(ir.capabilities, 'text-control')?.meta?.reset;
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
    const positioningCap = capabilityOf(ir.capabilities, 'positioning');
    const focusScopeCap = capabilityOf(ir.capabilities, 'focusScope');
    const boundaryCap = capabilityOf(ir.capabilities, 'boundary');
    const viewInputsCap = positioningCap ?? focusScopeCap;
    const compositeOverlay = Boolean(
      overlay && (presenceCap || positioningCap || focusScopeCap || boundaryCap)
    );
    const axisCap = capabilityOf(ir.capabilities, 'axis');
    let publishView: ts.Identifier | undefined;
    let attachGeometry: ((root: string, signal: string) => readonly ts.Statement[]) | undefined;
    let commitGeometry: (() => readonly ts.Statement[]) | undefined;
    /** Root controllers that follow one value: attached per view, then synced after each commit. */
    const rootSyncs: {
      publish?: ts.Identifier;
      attach(root: string, signal: string): readonly ts.Statement[];
      commit(): readonly ts.Statement[];
    }[] = [];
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
    const hitParticipation = capabilityOf(ir.capabilities, 'hitParticipation');
    const focusEntry = capabilityOf(ir.capabilities, 'focusEntry');
    for (const { cap, input, name, publisher, module, type, args } of [
      {
        cap: hitParticipation,
        input: 'mode',
        name: '$hit',
        publisher: '$publishHit',
        module: 'hit-participation',
        type: 'HitParticipationTarget',
        args: undefined,
      },
      {
        cap: focusEntry,
        input: 'disabled',
        name: '$focusEntry',
        publisher: '$publishFocusEntry',
        module: 'focus-entry',
        type: 'FocusEntryTarget',
        args: ['strategy', 'fallback'].map((policy) => {
          const value = focusEntry?.policies?.[policy];
          return value ? f.createStringLiteral(value) : id('undefined');
        }),
      },
    ]) {
      if (!cap) continue;
      if (!host.viewCommit)
        reject(
          'host-lowering',
          cap.source,
          `${unit.description.name} host binding has no view-commit realization for ${cap.kind}.`,
          [ir.id]
        );
      const viewCommit = host.viewCommit;
      const target = id(names.take(name));
      const targetClass = id(imports.add(`@proto.ui/compiler/support/${module}`, type));
      body.push(
        host.stable(target.text, f.createNewExpression(targetClass, undefined, args ?? []))
      );
      const fn = cap.inputs.find((item) => item.name === input)?.fn;
      const sync = (environment: Environment) =>
        fn ? [exprStmt(call(member(target, 'sync'), [read(fn, environment)]))] : [];
      const readsInputs = fn !== undefined && info.behaviors.get(fn)!.readsInputs;
      let publish: ts.Identifier | undefined;
      if (fn && info.writtenFields.size > 0) {
        publish = id(names.take(publisher));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            publish,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block([...(readsInputs ? [variable(current, readOwner())] : []), ...sync(snapshot)])
          )
        );
      }
      rootSyncs.push({
        ...(publish ? { publish } : {}),
        attach: (rootName, signalName) => [
          exprStmt(call(member(target, 'attach'), [id(rootName), id(signalName)])),
          ...(readsInputs ? [variable(current, readOwner())] : []),
          ...sync(snapshot),
        ],
        commit: () => (fn ? viewCommit.commit([], sync(rendered), undefined, sync(live)) : []),
      });
    }
    const publishRoot = (): ts.Statement[] =>
      rootSyncs.flatMap(({ publish }) => (publish ? [exprStmt(call(publish))] : []));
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
        const axisOptionEntries = axisCap.inputs.map((input) =>
          property(input.name, read(input.fn, snapshot))
        );
        const policy = Object.entries(axisCap.policies ?? {}).map(([name, value]) =>
          property(name, f.createStringLiteral(value))
        );
        const regions = axisCap.meta?.regions;
        if (regions?.travelRole)
          policy.push(property('travel', surfacesOf(regions.family, regions.travelRole)));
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
              ...(policy.length ? [f.createObjectLiteralExpression(policy)] : []),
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
          ...publishRoot(),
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
      ...(focusRovingProvider || focusTarget
        ? {
            capability: (cap: string, op: string | undefined, args: readonly ts.Expression[]) => {
              if (cap === 'focusRoving' && op && focusRovingProvider) {
                return call(member(focusRovingProvider, op), args);
              }
              if (cap === 'focus' && op === 'focusSelf' && focusTarget) {
                return call(member(focusTarget, 'focusSelf'), args);
              }
              reject('host-lowering', ir.source, `Cannot deliver ${cap}.${op ?? ''}.`);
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
      if (regions && bodyParts.has(regions.family))
        for (const key of ['trigger', 'anchor'] as const)
          if (regions[key])
            regionParts.push(property(key, surfacesOf(regions.family, regions[key])));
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
    /** A contact the axis took as a movement ends without committing the press. */
    const press = (phase: string, handler: ts.Expression) =>
      property(
        phase,
        f.createArrayLiteralExpression([
          phase === 'commit' && axisCap?.policies?.activation === 'directional'
            ? call(id(imports.add('@proto.ui/compiler/support/axis-gesture', 'unlessDragged')), [
                handler,
              ])
            : handler,
        ])
      );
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
        else presses.push(press(binding.phase, binding.handler));
      }
    }
    if (
      accessible?.callback &&
      !ir.connections?.some((connection) => connection.event === 'press.commit')
    )
      presses.push(
        press(
          'commit',
          arrow(
            block([
              exprStmt(
                call(actions('observeNativeAction'), [invoke(accessible.callback, [], snapshot)])
              ),
            ])
          )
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
    for (const controller of rootSyncs) viewGroups.push(...controller.attach(root, signal));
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
      if (claim.subs.length || partRelationsName) {
        const subScope = names.scope();
        const domainParam = subScope.take('$d');
        attachArgs.push(
          functionArrow(
            [param(domainParam)],
            f.createArrayLiteralExpression([
              ...(partRelationsName
                ? [
                    call(member(id(partRelationsName), 'join'), [
                      f.createStringLiteral(claim.family.family.id),
                      id(domainParam),
                    ]),
                  ]
                : []),
              ...claim.subs.map((sub) => {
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
              }),
            ])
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
            ownClaim
              ? f.createObjectLiteralExpression([
                  property('family', f.createStringLiteral(ownClaim.family.family.id)),
                  property('role', f.createStringLiteral(ownClaim.role)),
                  property('participant', id(ownClaim.partName)),
                ])
              : id('undefined'),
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
        ? member(published ?? id(renderInputs), 'styleProjection')
        : styleProjection();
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
                        ...publishRoot(),
                        ...(provided?.notify(keys) ?? []),
                      ],
                    }
                  : viewPublisher || publishRoot().length || provided?.capture.length
                    ? {
                        publish: (keys: readonly string[]) => [
                          ...(viewPublisher ? [exprStmt(call(viewPublisher))] : []),
                          ...publishRoot(),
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
    if (textResetCmd && nativeControlVar) {
      const valueParam = f.createParameterDeclaration(
        undefined,
        undefined,
        'value',
        f.createToken(ts.SyntaxKind.QuestionToken),
        f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)
      );
      handleMembers.push(
        f.createMethodSignature(
          undefined,
          propertyName(textResetCmd),
          undefined,
          undefined,
          [valueParam],
          f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword)
        )
      );
      properties.push(
        f.createMethodDeclaration(
          undefined,
          undefined,
          propertyName(textResetCmd),
          undefined,
          undefined,
          [valueParam],
          f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword),
          block([
            f.createIfStatement(
              f.createPrefixUnaryExpression(
                ts.SyntaxKind.ExclamationToken,
                call(member(owner, 'active'))
              ),
              f.createReturnStatement(f.createFalse())
            ),
            f.createReturnStatement(call(member(nativeControlVar, 'resetValue'), [id('value')])),
          ])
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
    if (focus?.meta?.blurCommand && focusTarget) {
      const command = focus.meta.blurCommand;
      handleMembers.push(
        f.createMethodSignature(
          undefined,
          propertyName(command),
          undefined,
          undefined,
          [],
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
          [],
          f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
          block([exprStmt(call(member(focusTarget, 'blurSelf')))])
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
    for (const controller of rootSyncs) body.push(...controller.commit());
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
        const value =
          admitsInputs && publicOwner
            ? member(call(member(publicOwner.expression, 'read')), input.name)
            : inputReads.get(input.id);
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
      if (captureInRender || (host.reactiveInputSync && publicOwner)) {
        for (const input of ir.props) {
          const value =
            admitsInputs && publicOwner
              ? member(call(member(publicOwner.expression, 'read')), input.name)
              : inputReads.get(input.id);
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
          cap.kind === 'focusEntry' ||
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
