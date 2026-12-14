/** Complete native TypeScript modules for the checked local component slice. */
import ts from 'typescript';
import {
  componentBodies,
  hasSlot,
  viewNodes,
  lookupDataType,
  type Expr,
  type Binding,
  type CommitEffect,
  type ContextKeyIR,
  type Stmt,
  type ViewNode,
  type ValueType,
} from '../ir.ts';
import { trivialPureValue, type LoweredUnit, type TaskPlan } from '../middle.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { ImportBag, NameAllocator, IDENT_RE } from './code-writer.ts';
import {
  lowerTsStatements,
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
  sourceFile,
  literalNode,
  plainNode,
  textType,
} from './typescript-ast.ts';
import {
  allocDataUsage,
  tsTypeNode,
  lowerEquality,
  lowerDataDeclarations,
  type DataContext,
} from './typescript-data.ts';
import { SCALAR_READ, inputShape, lowerInputRead, lowerReadValue } from './typescript-input.ts';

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
  initialize(value: ts.Expression): readonly ts.Statement[];
  write(value: ts.Expression): readonly ts.Statement[];
}
export interface LocalHostContext {
  names: NameAllocator;
  imports: ImportBag;
  localName: string;
  publicName: string;
  authoredName: string;
  propsName: string;
  props: string;
  hasChildren: boolean;
  hasEvents: boolean;
}
/** Public input declaration already resolved by the language compiler. */
export interface NativeInput {
  name: string;
  type: ts.TypeNode;
  optional: boolean;
  defaultValue?: ts.Expression;
  defaultFactory?: boolean;
}
export interface NativeSignal {
  name: string;
  type: ts.TypeNode;
  unit: boolean;
}
export interface NativeContextRead {
  initialize: ts.Expression;
  value(reference: ts.Expression): ts.Expression;
}
export interface NativeContextProvider {
  setup: readonly ts.Statement[];
  wrap(view: ts.Expression): ts.Expression;
}
export interface NativeLifecycle {
  setup: readonly ts.Statement[];
}
export interface NativeTaskGroup {
  expression: ts.Expression;
  setup: readonly ts.Statement[];
}
export interface LocalHost {
  input(spec: NativeInput): ts.Expression;
  signal(spec: NativeSignal, origin: string): ts.Expression;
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
    origin: string
  ): NativeContextRead;
  contextProvide(key: ts.Expression, value: ts.Expression, origin: string): NativeContextProvider;
  inputAbsence: 'own-property' | 'defined-value';
  hasOwnInput?: (name: string) => ts.Expression;
  storage(name: string, type: ts.TypeNode, writable: boolean, hint: string): LocalStorage;
  slot(): ts.Expression;
  element(
    tag: string,
    svg: boolean,
    attributes: readonly [string, ts.Expression][],
    children: readonly ts.Expression[]
  ): ts.Expression;
  flattenSlots?: boolean;
  inactive?: ts.Expression;
  /** Native invalidation after the already planned commit, when storage is not reactive. */
  notify?: () => ts.Statement;
  /** Owner lease for the narrow public scalar module path. */
  publicOwner?: {
    expression: ts.Expression;
    initialize(inputs: ts.Expression, reader: ts.Expression): readonly ts.Statement[];
    release?: () => readonly ts.Statement[];
  };
  lifecycle?: (
    created: ts.Expression | undefined,
    unmounted: ts.Expression | undefined
  ) => NativeLifecycle;
  taskGroup?: (name: string, initializer: ts.Expression) => NativeTaskGroup;
  appearance(type: ts.TypeNode, origin: string): ts.Expression;
  declarations?: () => readonly ts.Statement[];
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

/** A read-only host module has no owner, events or retained state. Its inputs
 * are validated and captured once per render before the common view runs. */
function readonlyInputModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    facts = unit.bodies.get(ir.id)!;
  return (
    ir.props.length > 0 &&
    !ir.fields.length &&
    !ir.signals.length &&
    !ir.actions.length &&
    !ir.projections.length &&
    !ir.consumes.length &&
    !ir.provides.length &&
    !ir.created.length &&
    !ir.unmounted?.length &&
    !ir.tasks.length &&
    !ir.capabilities.length &&
    !ir.observers?.length &&
    !ir.connections?.length &&
    !ir.controlled?.length &&
    !ir.props.some((p) => p.controlMode) &&
    ![...viewNodes(ir.view)].some(
      (n) => n.kind === 'child' || (n.kind === 'element' && n.activate)
    ) &&
    ir.behaviors.every((fn) => !facts.reachedBehaviors.has(fn.binding.id) || fn.phase === 'pure') &&
    ![...facts.behaviors.values()].some((f) => f.mayFail || f.hasEffects || f.writes.size)
  );
}

function contextConsumerModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  return (
    unit.description.language === 'typescript' &&
    !info.localOnly &&
    ir.props.length === 0 &&
    ir.fields.length === 0 &&
    ir.signals.length === 0 &&
    ir.actions.length === 0 &&
    ir.projections.length === 0 &&
    ir.consumes.length > 0 &&
    ir.provides.length === 0 &&
    ir.created.length === 0 &&
    !ir.unmounted?.length &&
    ir.tasks.length === 0 &&
    ir.capabilities.length === 0 &&
    !ir.observers?.length &&
    !ir.connections?.length &&
    !ir.controlled?.length &&
    componentBodies(ir).length === 1 &&
    ir.keys.length > 0 &&
    !unit.reachedExterns.length &&
    [...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        (node.kind === 'element' &&
          !node.activate &&
          !node.children.some((child) => child.kind === 'child' || child.kind === 'slot'))
    ) &&
    [...info.behaviors.values()].every(
      (facts) => !facts.mayFail && !facts.hasEffects && !facts.writes.size
    ) &&
    ir.behaviors.every((fn) => !info.reachedBehaviors.has(fn.binding.id) || fn.phase === 'pure')
  );
}

function contextProviderModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!,
    provide = ir.provides[0],
    provider = provide && ir.behaviors.find((fn) => fn.binding.id === provide.fn),
    facts = provider && info.behaviors.get(provider.binding.id),
    key = provide && ir.keys.find((item) => item.binding.id === provide.key);
  return (
    unit.description.language === 'typescript' &&
    !info.localOnly &&
    ir.props.length === 1 &&
    ir.fields.length === 0 &&
    ir.signals.length === 0 &&
    ir.actions.length === 0 &&
    ir.projections.length === 0 &&
    ir.consumes.length === 0 &&
    ir.provides.length === 1 &&
    ir.created.length === 0 &&
    !ir.unmounted?.length &&
    ir.tasks.length === 0 &&
    ir.capabilities.length === 0 &&
    !ir.observers?.length &&
    !ir.connections?.length &&
    !ir.controlled?.length &&
    componentBodies(ir).length === 1 &&
    ir.keys.length === 1 &&
    Boolean(key && provider && facts) &&
    ir.props[0]!.type === key!.binding.type &&
    provider!.phase === 'pure' &&
    facts!.reads.has(ir.props[0]!.id) &&
    !facts!.mayFail &&
    !facts!.hasEffects &&
    !facts!.writes.size &&
    !unit.reachedExterns.length &&
    hasSlot(ir.view) &&
    [...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        node.kind === 'slot' ||
        (node.kind === 'element' &&
          !node.activate &&
          !node.children.some((child) => child.kind === 'child'))
    ) &&
    [...info.behaviors.values()].every(
      (behavior) => !behavior.mayFail && !behavior.hasEffects && !behavior.writes.size
    ) &&
    ir.behaviors.every((fn) => !info.reachedBehaviors.has(fn.binding.id) || fn.phase === 'pure')
  );
}

function publicTransactionStatement(
  statement: Stmt,
  fields: ReadonlySet<string>,
  signals: ReadonlySet<string>,
  writes: ReadonlySet<string>
): boolean {
  switch (statement.kind) {
    case 'set':
      return fields.has(statement.target);
    case 'emit':
      return signals.has(statement.target);
    case 'return':
    case 'fail':
    case 'let':
      return true;
    case 'commit':
      return (
        new Set(statement.fields).size === writes.size &&
        statement.fields.every((field) => writes.has(field)) &&
        statement.effects.every(
          (effect) => effect.kind === 'emit' && !effect.guard && signals.has(effect.target)
        )
      );
    case 'if':
      return (
        statement.then.every((item) => publicTransactionStatement(item, fields, signals, writes)) &&
        statement.else.every((item) => publicTransactionStatement(item, fields, signals, writes))
      );
    default:
      return false;
  }
}

function publicTransactionCanFallThrough(statements: readonly Stmt[]): boolean {
  const last = statements[statements.length - 1];
  if (!last) return true;
  if (last.kind === 'return' || last.kind === 'fail' || last.kind === 'exit') return false;
  if (last.kind === 'if')
    return publicTransactionCanFallThrough(last.then) || publicTransactionCanFallThrough(last.else);
  return true;
}

function lifecycleModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!,
    lifecycle = [...ir.created, ...(ir.unmounted ?? [])],
    functions = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn] as const));
  if (
    unit.description.language !== 'typescript' ||
    unit.target === 'vue2' ||
    !lifecycle.length ||
    ir.props.length ||
    ir.actions.length ||
    ir.consumes.length ||
    ir.provides.length ||
    ir.created.length > 1 ||
    (ir.unmounted?.length ?? 0) > 1 ||
    ir.fields.length === 0 ||
    ir.capabilities.length ||
    ir.tasks.length ||
    ir.observers?.length ||
    ir.connections?.length ||
    ir.controlled?.length ||
    ir.keys.length ||
    ir.families?.length ||
    unit.reachedExterns.length ||
    componentBodies(ir).length !== 1 ||
    ![...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        (node.kind === 'element' &&
          !node.activate &&
          !node.children.some((child) => child.kind === 'child' || child.kind === 'slot'))
    )
  )
    return false;
  const fields = new Set(ir.fields.map((field) => field.binding.id)),
    signals = new Set(ir.signals.map((signal) => signal.id));
  for (const id of lifecycle) {
    const fn = functions.get(id),
      facts = info.behaviors.get(id);
    if (
      !fn ||
      !facts ||
      !info.reachedBehaviors.has(id) ||
      fn.phase !== 'action' ||
      fn.params.length ||
      !fn.body.every((statement) =>
        publicTransactionStatement(statement, fields, signals, facts.writes)
      ) ||
      facts.capOps.size ||
      facts.mayFail
    )
      return false;
  }
  return [...info.behaviors.values()].every((facts) => !facts.capOps.size && !facts.mayFail);
}

function nativeTaskStatement(
  statement: Stmt,
  fields: ReadonlySet<string>,
  signals: ReadonlySet<string>,
  externs: ReadonlySet<string>,
  plan: TaskPlan
): boolean {
  if (statement.kind === 'let') return true;
  if (statement.kind === 'await') return externs.has(statement.extern);
  if (statement.kind === 'set') return fields.has(statement.target);
  if (statement.kind === 'return') return true;
  if (statement.kind === 'commit') {
    const index = plan.publicationIndex.get(statement),
      publication = index === undefined ? undefined : plan.publications[index];
    return (
      publication !== undefined &&
      statement.fields.length === publication.length &&
      statement.fields.every((field, i) => field === publication[i]) &&
      statement.effects.every(
        (effect) => effect.kind === 'emit' && !effect.guard && signals.has(effect.target)
      )
    );
  }
  return false;
}

function taskModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!,
    task = ir.tasks[0],
    action = ir.actions[0],
    taskFn = task && ir.behaviors.find((fn) => fn.binding.id === task.fn),
    actionFn = action && ir.behaviors.find((fn) => fn.binding.id === action.fn),
    taskFacts = task && info.behaviors.get(task.fn),
    actionFacts = action && info.behaviors.get(action.fn),
    plan = taskFacts?.task,
    externs = new Set(ir.externs.map((extern) => extern.binding.id));
  if (
    unit.description.language !== 'typescript' ||
    unit.target === 'vue2' ||
    !task ||
    !action ||
    !taskFn ||
    !actionFn ||
    !taskFacts ||
    !actionFacts ||
    !plan ||
    ir.tasks.length !== 1 ||
    ir.props.length ||
    ir.fields.length === 0 ||
    ir.consumes.length ||
    ir.provides.length ||
    ir.created.length ||
    ir.unmounted?.length ||
    ir.actions.length !== 1 ||
    ir.capabilities.length ||
    ir.observers?.length ||
    ir.connections?.length ||
    ir.controlled?.length ||
    ir.keys.length ||
    ir.families?.length ||
    ir.components.length ||
    ir.externs.length !== 1 ||
    ir.externs[0]?.intrinsic !== 'delay' ||
    !ir.externs[0].targets.includes(unit.target) ||
    componentBodies(ir).length !== 1 ||
    !plan.resumes.size ||
    plan.splits.size ||
    ![...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        (node.kind === 'element' &&
          !node.children.some((child) => child.kind === 'child' || child.kind === 'slot'))
    ) ||
    ir.view.kind !== 'element' ||
    ir.view.activate !== action.fn
  )
    return false;
  const fields = new Set(ir.fields.map((field) => field.binding.id)),
    signals = new Set(ir.signals.map((signal) => signal.id));
  if (
    taskFn.phase !== 'task' ||
    actionFn.phase !== 'action' ||
    actionFn.params.length ||
    actionFacts.capOps.size ||
    actionFacts.mayFail ||
    !actionFn.body.every((statement) => {
      if (statement.kind === 'let' || statement.kind === 'return') return true;
      return (
        statement.kind === 'commit' &&
        statement.fields.length === 0 &&
        statement.effects.length === 1 &&
        statement.effects[0]?.kind === 'call' &&
        statement.effects[0].effect === 'start' &&
        statement.effects[0].fn === task.fn
      );
    }) ||
    !taskFn.body.every((statement) =>
      nativeTaskStatement(statement, fields, signals, externs, plan)
    )
  )
    return false;
  return [...info.behaviors.values()].every((facts) => !facts.capOps.size && !facts.mayFail);
}

function publicTransactionModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  if (
    unit.description.language !== 'typescript' ||
    info.localOnly ||
    !ir.fields.length ||
    !ir.actions.length ||
    !ir.projections.length ||
    ir.consumes.length ||
    ir.provides.length ||
    ir.created.length ||
    ir.unmounted?.length ||
    ir.tasks.length ||
    ir.capabilities.length ||
    ir.observers?.length ||
    ir.connections?.length ||
    ir.controlled?.length ||
    ir.keys.length ||
    ir.families?.length ||
    unit.reachedExterns.length ||
    componentBodies(ir).length !== 1 ||
    ![...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        (node.kind === 'element' &&
          !node.children.some((child) => child.kind === 'child' || child.kind === 'slot'))
    )
  )
    return false;

  const functions = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn] as const)),
    fields = new Set(ir.fields.map((field) => field.binding.id)),
    signals = new Set(ir.signals.map((signal) => signal.id));
  for (const field of ir.fields) {
    const init = functions.get(field.init);
    if (!init || !info.reachedBehaviors.has(field.init) || init.phase !== 'init') return false;
  }
  for (const projection of ir.projections) {
    const fn = functions.get(projection.fn);
    if (!fn || !info.reachedBehaviors.has(projection.fn) || fn.phase !== 'pure') return false;
  }
  for (const action of ir.actions) {
    const fn = functions.get(action.fn),
      facts = info.behaviors.get(action.fn);
    if (
      !fn ||
      !facts ||
      !info.reachedBehaviors.has(action.fn) ||
      fn.phase !== 'action' ||
      facts.capOps.size ||
      !fn.body.every((statement) =>
        publicTransactionStatement(statement, fields, signals, facts.writes)
      )
    )
      return false;
  }
  return true;
}

/**
 * Admit public modules whose normalized action statements stay within the
 * shared TypeScript transaction lowering. State writes, typed returns, signal
 * effects, and failure before publication are all represented by checked IR
 * facts and explicit commit boundaries.
 */
function publicModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!,
    field = ir.fields[0],
    action = ir.actions[0],
    projection = ir.projections[0];
  if (
    unit.description.language !== 'typescript' ||
    info.localOnly ||
    ir.consumes.length ||
    ir.provides.length ||
    ir.created.length ||
    ir.unmounted?.length ||
    ir.tasks.length ||
    ir.capabilities.length ||
    ir.observers?.length ||
    ir.connections?.length ||
    ir.controlled?.length ||
    ir.keys.length ||
    ir.families?.length ||
    unit.reachedExterns.length ||
    componentBodies(ir).length !== 1 ||
    !field ||
    !action ||
    !projection ||
    ![...viewNodes(ir.view)].every(
      (node) =>
        node.kind === 'text' ||
        (node.kind === 'element' &&
          !node.children.some((child) => child.kind === 'child' || child.kind === 'slot'))
    )
  ) {
    return false;
  }
  const scalarFastPath =
    ir.props.length <= 1 &&
    ['bool', 'number'].includes(field.binding.type) &&
    (!ir.props[0] || ir.props[0].type === field.binding.type);
  const hasViewActivation = [...viewNodes(ir.view)].some(
    (node) => node.kind === 'element' && node.activate
  );
  if (!scalarFastPath || hasViewActivation) return publicTransactionModule(unit);
  if (ir.fields.length !== 1 || ir.actions.length !== 1 || ir.projections.length !== 1)
    return publicTransactionModule(unit);
  const functions = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn] as const)),
    init = functions.get(field.init),
    act = functions.get(action.fn),
    proj = functions.get(projection.fn);
  if (
    !init ||
    !act ||
    !proj ||
    !info.reachedBehaviors.has(field.init) ||
    !info.reachedBehaviors.has(action.fn) ||
    !info.reachedBehaviors.has(projection.fn) ||
    init.phase !== 'init' ||
    act.phase !== 'action' ||
    proj.phase !== 'pure' ||
    proj.binding.type !== field.binding.type ||
    act.params.length !== 1 ||
    act.params[0]?.type !== field.binding.type
  )
    return false;

  const writeAction =
    act.binding.type === field.binding.type &&
    act.body.length === 4 &&
    act.body[0]?.kind === 'set' &&
    act.body[0].target === field.binding.id &&
    act.body[1]?.kind === 'let' &&
    act.body[1].binding.type === field.binding.type &&
    act.body[1].value.kind === 'state' &&
    act.body[1].value.id === field.binding.id &&
    act.body[2]?.kind === 'commit' &&
    act.body[2].fields.length === 1 &&
    act.body[2].fields[0] === field.binding.id &&
    act.body[2].effects.length === 0 &&
    act.body[3]?.kind === 'return' &&
    act.body[3].value?.kind === 'ref' &&
    act.body[3].value.id === act.body[1].binding.id &&
    info.writtenFields.has(field.binding.id);
  const verifyBranch = act.body[0]?.kind === 'if' ? act.body[0] : undefined;
  const verifyAction =
    act.binding.type === 'unit' &&
    verifyBranch?.test.kind === 'bin' &&
    verifyBranch.test.op === 'eq' &&
    verifyBranch.test.left.kind === 'state' &&
    verifyBranch.test.left.id === field.binding.id &&
    verifyBranch.test.right.kind === 'ref' &&
    verifyBranch.test.right.id === act.params[0]?.id &&
    verifyBranch.then.length === 2 &&
    verifyBranch.then[0]?.kind === 'commit' &&
    verifyBranch.then[0].fields.length === 0 &&
    verifyBranch.then[0].effects.length === 0 &&
    verifyBranch.then[1]?.kind === 'return' &&
    verifyBranch.then[1].value === undefined &&
    verifyBranch.else.length === 1 &&
    verifyBranch.else[0]?.kind === 'fail' &&
    !info.writtenFields.has(field.binding.id);
  if (!writeAction && !verifyAction) return publicTransactionModule(unit);
  return ![...info.behaviors.entries()].some(
    ([id, facts]) =>
      facts.capOps.size ||
      facts.hasEffects ||
      facts.writes.size > 1 ||
      (facts.mayFail && (!verifyAction || id !== action.fn))
  );
}

/** Admission belongs to the shared language path, not a host binding. */
export function supportsLocalModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!,
    contextModule = contextConsumerModule(unit),
    providerModule = contextProviderModule(unit),
    lifecycle = lifecycleModule(unit),
    task = taskModule(unit);
  return (
    unit.description.language === 'typescript' &&
    (info.localOnly ||
      readonlyInputModule(unit) ||
      publicModule(unit) ||
      contextModule ||
      providerModule ||
      lifecycle ||
      task) &&
    componentBodies(ir).length === 1 &&
    !ir.types.some((type) => type.kind === 'part' || type.kind === 'parts') &&
    (contextModule || providerModule || !ir.keys.length) &&
    !ir.families?.length &&
    (task || !unit.reachedExterns.length) &&
    ![...info.behaviors.values()].some((facts) => facts.capOps.size)
  );
}

export function lowerLocalModule(
  unit: LoweredUnit,
  bindHost: LocalHostBinding,
  options: {
    publicName?: string;
    localName?: string;
    trustedHostTypes?: boolean;
    reactEarlier?: boolean;
  } = {}
): ts.SourceFile | undefined {
  if (!supportsLocalModule(unit)) return undefined;
  if (options.reactEarlier && publicModule(unit)) return undefined;
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  const publicName = options.publicName ?? ir.name;
  if (!IDENT_RE.test(publicName))
    unsupportedHostName(
      unit.target,
      publicName,
      ir.source,
      'A component export requires a native identifier.',
      [ir.id]
    );
  const names = new NameAllocator();
  for (const name of ['Object', 'Number', 'String', 'BigUint64Array', 'Float64Array', 'undefined'])
    names.take(name);
  const localName = names.take(options.localName ?? publicName),
    propsName = names.take(`${publicName}Props`);
  const imports = new ImportBag(names);
  const hasChildren = hasSlot(ir.view);
  const props = names.take(hasChildren || ir.props.length ? 'props' : '_props');
  const hasEvents = Boolean(
    ir.connections?.length ||
    [...viewNodes(ir.view)].some((node) => node.kind === 'element' && node.activate)
  );
  const host = bindHost({
    names,
    imports,
    localName,
    publicName,
    authoredName: ir.name,
    propsName,
    props,
    hasChildren,
    hasEvents,
  });
  const isReadonlyModule = readonlyInputModule(unit),
    isPublicModule = publicModule(unit),
    isContextModule = contextConsumerModule(unit),
    isProviderModule = contextProviderModule(unit),
    isLifecycleModule = lifecycleModule(unit),
    isTaskModule = taskModule(unit),
    publicOwner = isPublicModule ? host.publicOwner : undefined;
  if (isPublicModule && !publicOwner)
    throw new TypeError('The selected host has no public owner realization.');
  const data: DataContext = {
    ir,
    dataUsage: allocDataUsage(ir, names),
    needSameTokens: false,
    needTextFold: false,
    needTextContains: false,
    sameTokensName: names.take('sameTokens'),
  };
  const typeOf = (type: ValueType) => tsTypeNode(data, type);
  const contextSupport = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  const contextKeys = new Map<string, ts.Expression>();
  for (const key of ir.keys) {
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
        lowerReadValue(ir, contextSupport, key.binding.type, raw, origin, undefined, false)
      ),
      same = f.createArrowFunction(
        undefined,
        undefined,
        [param('$contextLeft'), param('$contextRight')],
        undefined,
        undefined,
        lowerEquality(data, key.binding.type, left, right, true)
      );
    contextKeys.set(key.binding.id, host.contextKey(key, typeOf(key.binding.type), check, same));
  }
  const functions = new Map(
    ir.behaviors
      .filter((fn) => info.reachedBehaviors.has(fn.binding.id))
      .map((fn) => [fn.binding.id, fn])
  );
  const fnNames = new Map([...functions].map(([key, fn]) => [key, names.take(fn.binding.name)]));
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
            info.writtenFields.has(key),
            field.binding.name
          ),
        },
      ] as const;
    })
  );
  const inputs: ts.Statement[] = [];
  const inputReads = new Map<string, ts.Expression>();
  const inputPlaces = new Map<string, ts.Expression>();
  for (const input of ir.props) {
    const { inner, presence } = inputShape(ir, input);
    const type = input.options ? f.createUnionTypeNode(input.options.map(textType)) : typeOf(inner);
    const raw = host.input({
      name: input.name,
      type,
      optional: presence || input.default !== undefined,
      ...(input.default
        ? {
            defaultValue: literalNode(input.default),
            defaultFactory: input.default.kind === 'tokens',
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
      (symbol) => id(imports.add('@proto.ui/compiler/support/values', symbol)),
      options.trustedHostTypes ?? false,
      host.inputAbsence,
      host.hasOwnInput?.(input.name)
    );
    inputs.push(variable(name, value));
    inputReads.set(input.id, value);
    inputPlaces.set(input.id, id(name));
  }
  const signalReads = new Map<string, ts.Expression>(),
    signalKeys = new Map<string, string>();
  for (const signal of ir.signals) {
    signalReads.set(
      signal.id,
      host.signal(
        { name: signal.name, type: typeOf(signal.type), unit: signal.type === 'unit' },
        `${publicName}.${signal.name}`
      )
    );
    signalKeys.set(signal.id, names.take(`$signal_${signal.name}`));
  }
  const bindings: readonly Binding[] = [
    ...ir.props,
    ...ir.fields.map((field) => field.binding),
    ...ir.consumes.map((context) => context.binding),
  ];
  const captured = (fn: string) =>
    bindings.filter((binding) => info.behaviors.get(fn)!.reads.has(binding.id));
  type Environment = Map<string, ts.Expression>;
  const live: Environment = new Map([
    ...inputPlaces,
    ...signalReads,
    ...[...fields].map(([key, field]) => [key, field.storage.live] as const),
  ]);
  const rendered: Environment = new Map([
    ...inputReads,
    ...signalReads,
    ...[...fields].map(([key, field]) => [key, field.storage.rendered] as const),
  ]);
  const contextReads: ts.Statement[] = [];
  for (const context of ir.consumes) {
    const key = contextKeys.get(context.key),
      keyInfo = ir.keys.find((item) => item.binding.id === context.key);
    if (!key || !keyInfo)
      throw new TypeError(`Unknown Context key ${context.key} for ${context.binding.id}.`);
    const name = names.take(`context_${context.binding.name}`),
      read = host.contextRead(
        key,
        typeOf(context.binding.type),
        keyInfo.debugName,
        `${publicName}.${context.binding.name}`
      ),
      reference = id(name),
      value = read.value(reference);
    contextReads.push(variable(name, read.initialize));
    live.set(context.binding.id, value);
    rendered.set(context.binding.id, value);
  }
  const inputObject = (values: ReadonlyMap<string, ts.Expression>) =>
    f.createObjectLiteralExpression(
      [
        ...ir.props.map((input) => property(input.name, values.get(input.id)!)),
        ...ir.signals.map((signal) => property(signalKeys.get(signal.id)!, values.get(signal.id)!)),
      ],
      true
    );
  const inputSnapshot =
    ir.props.length || ir.signals.length
      ? inputObject(new Map([...inputPlaces, ...signalReads]))
      : id('undefined');
  const inputReader = arrow(
    ir.props.length || ir.signals.length
      ? inputObject(new Map([...inputReads, ...signalReads]))
      : id('undefined')
  );
  const invoke = (
    fn: string,
    values: readonly ts.Expression[],
    environment: Environment
  ): ts.Expression => {
    const behavior = functions.get(fn)!;
    if (!behavior) throw new TypeError(`Unknown reached behavior ${fn}.`);
    const value = trivialPureValue(behavior);
    if (value) return expression(value, environment, new Map());
    const closure =
      behavior.phase === 'action'
        ? []
        : captured(fn).map((binding) => environment.get(binding.id)!);
    return call(id(fnNames.get(fn)!), [...closure, ...values]);
  };
  const expression = (
    value: Expr,
    environment: Environment,
    locals: ReadonlyMap<string, string>
  ): ts.Expression =>
    lowerExpression(value, {
      reference(ref) {
        if (ref.kind === 'derived') return invoke(ref.id, [], environment);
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
        return invoke(fn, args, environment);
      },
      equal(expr, left, right) {
        return lowerEquality(data, expr.operandType, left, right);
      },
      capability() {
        throw new TypeError(
          'Local TypeScript backend received a capability without a realization.'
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
  const statements = (
    list: readonly Stmt[],
    environment: Environment,
    locals: Map<string, string>,
    scope: NameAllocator,
    previous: ReadonlyMap<string, ts.Expression> = new Map(),
    returnValue?: (value: Expr | undefined) => readonly ts.Statement[],
    failure?: (statement: Extract<Stmt, { kind: 'fail' }>) => readonly ts.Statement[],
    extensions: {
      set?: (target: string, value: ts.Expression, scope: NameAllocator) => readonly ts.Statement[];
      call?: (
        statement: Extract<Stmt, { kind: 'call' }>,
        args: readonly ts.Expression[],
        scope: NameAllocator
      ) => readonly ts.Statement[];
      emit?: (
        target: string,
        value: ts.Expression,
        scope: NameAllocator
      ) => readonly ts.Statement[];
      commit?: (
        statement: Extract<Stmt, { kind: 'commit' }>,
        scope: NameAllocator
      ) => readonly ts.Statement[];
      task?: {
        plan: TaskPlan;
        view: string;
        discard: string;
        joinSignature: () => {
          parameters: readonly ts.ParameterDeclaration[];
          type?: ts.TypeNode;
        };
        command: (
          statement: Extract<Stmt, { kind: 'await' }>,
          scope: NameAllocator
        ) => { before: readonly ts.Statement[]; operation: ts.Expression };
      };
    } = {}
  ): ts.Statement[] => {
    const ex = (value: Expr) => expression(value, environment, locals);
    return lowerTsStatements(list, scope, {
      expression: ex,
      bind: (binding, name) => locals.set(binding.id, name),
      labelHint: (label) => label,
      leaf: (stmt) => {
        if (stmt.kind === 'set')
          return extensions.set
            ? extensions.set(stmt.target, ex(stmt.value), scope)
            : fields.get(stmt.target)!.storage.write(ex(stmt.value));
        if (stmt.kind === 'call') {
          const args = stmt.args.map(ex);
          if (stmt.effect && extensions.call) return extensions.call(stmt, args, scope);
          if (!stmt.effect) return [exprStmt(invoke(stmt.fn, args, environment))];
        }
        if (stmt.kind === 'fail' && failure) return failure(stmt);
        if (stmt.kind === 'emit') {
          if (extensions.emit) return extensions.emit(stmt.target, ex(stmt.value), scope);
          const callback = signalReads.get(stmt.target);
          if (callback) {
            const signal = ir.signals.find((item) => item.id === stmt.target);
            if (!signal) throw new TypeError(`Unknown local signal ${stmt.target}.`);
            return [
              exprStmt(
                f.createCallChain(
                  callback,
                  f.createToken(ts.SyntaxKind.QuestionDotToken),
                  undefined,
                  signal.type === 'unit' ? [] : [ex(stmt.value)]
                )
              ),
            ];
          }
          reject(
            'host-lowering',
            stmt.source,
            'Local TypeScript backend has no signal realization.',
            [stmt.target]
          );
        }
        if (stmt.kind === 'commit' && extensions.commit) return extensions.commit(stmt, scope);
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
        if (stmt.kind === 'commit') {
          return stmt.effects.map((effect) => {
            if (effect.kind !== 'emit' || effect.guard)
              reject(
                'host-lowering',
                effect.source,
                'Local lifecycle has an unsupported committed effect.'
              );
            const callback = signalReads.get(effect.target),
              signal = ir.signals.find((item) => item.id === effect.target);
            if (!callback || !signal)
              reject('ir-shape', effect.source, 'Local lifecycle signal has no host callback.', [
                effect.target,
              ]);
            return exprStmt(
              f.createCallChain(
                callback!,
                f.createToken(ts.SyntaxKind.QuestionDotToken),
                undefined,
                signal!.type === 'unit' ? [] : [ex(effect.value)]
              )
            );
          });
        }
        reject(
          'host-lowering',
          stmt.source,
          `Local TypeScript backend has no ${stmt.kind} realization.`
        );
      },
      ret: returnValue,
      ...(extensions.task ? { task: extensions.task } : {}),
    }).nodes;
  };
  const taskStarts = new Map<string, (args: readonly ts.Expression[]) => ts.Expression>();
  const declarations: ts.Statement[] = [];
  for (const fn of functions.values()) {
    if (fn.phase === 'action' || fn.phase === 'task' || trivialPureValue(fn)) continue;
    const scope = names.scope(),
      environment = new Map<string, ts.Expression>(),
      locals = new Map<string, string>();
    const parameters = captured(fn.binding.id).map((binding) => {
      const name = scope.take(binding.name);
      environment.set(binding.id, id(name));
      return param(name, typeOf(binding.type));
    });
    for (const binding of fn.params) {
      const name = scope.take(binding.name);
      locals.set(binding.id, name);
      parameters.push(param(name, typeOf(binding.type)));
    }
    declarations.push(
      f.createFunctionDeclaration(
        undefined,
        undefined,
        fnNames.get(fn.binding.id)!,
        undefined,
        parameters,
        typeOf(fn.binding.type),
        block(statements(fn.body, environment, locals, scope))
      )
    );
  }
  const body: ts.Statement[] = isReadonlyModule ? [] : [...inputs];
  if (publicOwner) body.push(...publicOwner.initialize(inputSnapshot, inputReader));
  if (isContextModule) body.push(...contextReads);
  for (const field of fields.values())
    body.push(...field.storage.initialize(invoke(field.field.init, [], live)));
  if (isTaskModule) {
    const task = ir.tasks[0]!,
      taskFn = functions.get(task.fn)!,
      taskFacts = info.behaviors.get(task.fn)!,
      plan = taskFacts.task!,
      taskSupport = (name: string, typeOnly = false) =>
        id(imports.add('@proto.ui/compiler/support/owned-tasks', name, name, typeOnly)),
      taskViewName = names.take(`${taskFn.binding.name}View`),
      taskViewType = f.createTypeReferenceNode(id(taskViewName)),
      taskResultType = typeOf(taskFn.binding.type),
      taskControlType = f.createTypeReferenceNode(taskSupport('TaskControl', true), [
        taskViewType,
        taskResultType,
      ]),
      taskExitType = f.createTypeReferenceNode(taskSupport('TaskExit', true), [
        taskViewType,
        taskResultType,
      ]),
      taskSlots = new Map<string, string>();
    const taskMembers = [...fields.values()].map(({ field }) => {
      const slot = names.take(`$task_${field.binding.name}`);
      taskSlots.set(field.binding.id, slot);
      return f.createPropertySignature(
        [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
        propertyName(slot),
        undefined,
        typeOf(field.binding.type)
      );
    });
    declarations.push(
      f.createTypeAliasDeclaration(
        undefined,
        taskViewName,
        undefined,
        f.createTypeLiteralNode(taskMembers)
      )
    );

    const taskScope = names.scope(),
      taskViewParam = taskScope.take('$view'),
      taskControlParam = taskScope.take('$task'),
      taskEnvironment: Environment = new Map([
        ...[...fields].map(
          ([field, item]) => [field, member(id(taskViewParam), taskSlots.get(field)!)] as const
        ),
        ...signalReads,
      ]),
      taskLocals = new Map<string, string>(),
      taskParams = [param(taskViewParam, taskViewType), param(taskControlParam, taskControlType)];
    for (const binding of taskFn.params) {
      const name = taskScope.take(binding.name);
      taskLocals.set(binding.id, name);
      taskParams.push(param(name, typeOf(binding.type)));
    }
    const ownedDelay = taskSupport('ownedDelay'),
      taskBody = statements(
        taskFn.body,
        taskEnvironment,
        taskLocals,
        taskScope,
        new Map(),
        undefined,
        undefined,
        {
          set(target, value) {
            return [
              f.createExpressionStatement(
                f.createAssignment(
                  member(id(taskViewParam), taskSlots.get(target)! as string),
                  value
                )
              ),
            ];
          },
          commit(statement) {
            const result = statement.fields.flatMap((field) =>
              fields.get(field)!.storage.write(member(id(taskViewParam), taskSlots.get(field)!))
            );
            for (const effect of statement.effects) {
              if (effect.kind !== 'emit' || effect.guard)
                throw new TypeError('Native task received an unsupported committed effect.');
              const callback = signalReads.get(effect.target),
                signal = ir.signals.find((item) => item.id === effect.target);
              if (!callback || !signal)
                throw new TypeError(`Native task has no host callback for ${effect.target}.`);
              result.push(
                exprStmt(
                  f.createCallChain(
                    callback,
                    f.createToken(ts.SyntaxKind.QuestionDotToken),
                    undefined,
                    signal.type === 'unit'
                      ? []
                      : [expression(effect.value, taskEnvironment, taskLocals)]
                  )
                )
              );
            }
            return result;
          },
          task: {
            plan,
            view: taskViewParam,
            discard: taskScope.take('$discard'),
            joinSignature: () => ({
              parameters: [
                param(taskViewParam, taskViewType),
                param(taskControlParam, taskControlType),
              ],
              type: taskExitType,
            }),
            command(statement) {
              const extern = ir.externs.find((item) => item.binding.id === statement.extern);
              if (!extern?.intrinsic || extern.intrinsic !== 'delay')
                throw new TypeError(`Native task received unsupported extern ${statement.extern}.`);
              const signal = taskScope.take('$signal');
              return {
                before: [],
                operation: functionArrow(
                  [param(signal, f.createTypeReferenceNode(id('AbortSignal')))],
                  call(ownedDelay, [
                    ...statement.args.map((argument) =>
                      expression(argument, taskEnvironment, taskLocals)
                    ),
                    id(signal),
                  ])
                ),
              };
            },
          },
        }
      );
    body.push(
      f.createFunctionDeclaration(
        undefined,
        undefined,
        fnNames.get(task.fn)!,
        undefined,
        taskParams,
        taskExitType,
        block(taskBody)
      )
    );

    const groupName = names.take(`$${taskFn.binding.name}Tasks`),
      enterName = names.take('$enter'),
      bodyName = names.take('$taskBody'),
      viewName = names.take('$taskView'),
      committed = id(imports.add('@proto.ui/compiler/support/actions', 'committed')),
      groupDispatch = functionArrow(
        [param(enterName)],
        block([
          f.createReturnStatement(
            call(id(enterName), [
              functionArrow(
                [param(bodyName)],
                block([
                  variable(
                    viewName,
                    f.createObjectLiteralExpression(
                      [...fields].map(([field, item]) =>
                        property(taskSlots.get(field)!, item.storage.live)
                      ),
                      true
                    ),
                    taskViewType
                  ),
                  exprStmt(call(id(bodyName), [id(viewName)])),
                  f.createReturnStatement(committed),
                ])
              ),
            ])
          ),
        ])
      ),
      initializer = f.createNewExpression(
        taskSupport('OwnedTaskGroup'),
        [taskViewType, taskResultType],
        [f.createStringLiteral(task.policy), groupDispatch]
      );
    if (!host.taskGroup)
      throw new TypeError('The selected host has no native task group realization.');
    const group = host.taskGroup(groupName, initializer);
    body.push(...group.setup);
    taskStarts.set(task.fn, (args) => {
      const startScope = names.scope(),
        afterName = startScope.take('$afterCommit'),
        startView = startScope.take('$view'),
        startTask = startScope.take('$task'),
        observe = taskSupport('observeNativeTask');
      return call(member(group.expression, 'start'), [
        functionArrow([param(afterName)], call(id(afterName), [])),
        functionArrow(
          [param(startView, taskViewType), param(startTask, taskControlType)],
          call(id(fnNames.get(task.fn)!), [id(startView), id(startTask), ...args])
        ),
        observe,
      ]);
    });
  }
  const publicActions = isPublicModule
    ? publicTransactionModule(unit)
      ? new Set(ir.actions.map((action) => action.fn))
      : new Set([ir.actions[0]!.fn])
    : new Set<string>();
  for (const fn of functions.values()) {
    if (fn.phase !== 'action' || publicActions.has(fn.binding.id)) continue;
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
    const taskExtensions =
      isTaskModule && fn.binding.id === ir.actions[0]?.fn
        ? {
            commit(statement: Extract<Stmt, { kind: 'commit' }>) {
              if (
                statement.fields.length ||
                statement.effects.length !== 1 ||
                statement.effects[0]?.kind !== 'call' ||
                statement.effects[0].effect !== 'start'
              )
                reject(
                  'host-lowering',
                  statement.source,
                  'Native task starter has an unsupported commit.'
                );
              const effect = statement.effects[0]!,
                start = taskStarts.get(effect.fn);
              if (!start)
                reject('ir-shape', statement.source, 'Native task starter has no task group.', [
                  effect.fn,
                ]);
              return [
                exprStmt(start!(effect.args.map((argument) => expression(argument, live, locals)))),
              ];
            },
          }
        : {};
    body.push(
      f.createFunctionDeclaration(
        undefined,
        undefined,
        fnNames.get(fn.binding.id)!,
        undefined,
        [],
        typeOf(fn.binding.type),
        block([
          ...captures,
          ...statements(
            fn.body,
            live,
            locals,
            scope,
            previous,
            undefined,
            undefined,
            taskExtensions
          ),
        ])
      )
    );
  }
  const lifecycle =
    isLifecycleModule && host.lifecycle
      ? host.lifecycle(
          ir.created[0] ? call(id(fnNames.get(ir.created[0])!), []) : undefined,
          ir.unmounted?.[0] ? call(id(fnNames.get(ir.unmounted[0])!), []) : undefined
        )
      : undefined;
  if (isLifecycleModule && !lifecycle)
    throw new TypeError('The selected host has no native lifecycle realization.');
  if (lifecycle) body.push(...lifecycle.setup);
  const read = (fn: string, environment = rendered) => invoke(fn, [], environment);
  const publicLive = new Map<string, ts.Expression>(live);
  if (publicOwner) {
    const currentInputs = call(member(publicOwner.expression, 'read'));
    for (const input of ir.props) publicLive.set(input.id, member(currentInputs, input.name));
    for (const signal of ir.signals)
      publicLive.set(signal.id, member(currentInputs, signalKeys.get(signal.id)!));
  }
  let publicHandle: LocalPublicHandle | undefined,
    publicHandleDeclaration: ts.Statement | undefined,
    publicAppearance: ts.Expression | undefined;
  if (isPublicModule && publicTransactionModule(unit)) {
    const support = (name: string, typeOnly = false) =>
        id(imports.add('@proto.ui/compiler/support/values', name, name, typeOnly)),
      actionSupport = (name: string, typeOnly = false) =>
        id(imports.add('@proto.ui/compiler/support/actions', name, name, typeOnly)),
      actionFailure = actionSupport('ActionFailure'),
      actionValue = actionSupport('actionValue'),
      dispatchAction = actionSupport('dispatchAction'),
      sendSignals = actionSupport('sendSignals'),
      handleTypeName = names.take(`${publicName}Handle`),
      handleMembers: ts.TypeElement[] = [],
      properties: ts.ObjectLiteralElementLike[] = [],
      signalById = new Map(ir.signals.map((signal) => [signal.id, signal] as const)),
      effectsType = f.createArrayTypeNode(
        f.createFunctionTypeNode(undefined, [], f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword))
      );
    const appearanceType = f.createTypeLiteralNode(
      ir.projections.map((projection) =>
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName(projection.name),
          undefined,
          typeOf(functions.get(projection.fn)!.binding.type)
        )
      )
    );
    publicAppearance = host.appearance(appearanceType, `${publicName}.appearance`);
    for (const projection of ir.projections) {
      const projectionType = typeOf(functions.get(projection.fn)!.binding.type),
        getter = f.createGetAccessorDeclaration(
          undefined,
          propertyName(projection.name),
          [],
          projectionType,
          block([
            exprStmt(call(member(publicOwner!.expression, 'read'))),
            f.createReturnStatement(invoke(projection.fn, [], publicLive)),
          ])
        );
      handleMembers.push(
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName(projection.name),
          undefined,
          projectionType
        )
      );
      properties.push(getter);
    }
    for (const action of ir.actions) {
      const fn = functions.get(action.fn)!,
        facts = info.behaviors.get(action.fn)!,
        scope = names.scope(),
        locals = new Map<string, string>(),
        actionParamNames = fn.params.map((item) => scope.take(item.name)),
        actionInputNames = fn.params.map((item) => scope.take(`${item.name}Input`)),
        actionParams = fn.params.map((item, index) => {
          const name = actionParamNames[index]!;
          return param(name, typeOf(item.type));
        }),
        resultType = f.createTypeReferenceNode(actionSupport('ActionDispatch', true), [
          typeOf(fn.binding.type),
        ]),
        outcomeType = f.createTypeReferenceNode(actionSupport('ActionResult', true)),
        actionEnvironment = new Map(publicLive),
        stages = new Map<string, ts.Expression>(),
        befores = new Map<string, ts.Expression>(),
        actionPrefix: ts.Statement[] = [],
        effectName = scope.take('effects'),
        outcomeName = scope.take('outcome');
      const actionInputs = fn.params.map((item, index) => {
        const raw = id(actionParamNames[index]!),
          input = lowerReadValue(
            ir,
            support,
            item.type,
            raw,
            f.createStringLiteral(`${publicName}.${action.name}.${item.name}`),
            undefined,
            false
          ),
          name = actionInputNames[index]!,
          data = lookupDataType(ir.types, item.type),
          materialize = !SCALAR_READ[item.type] && data?.kind !== 'text-literal';
        if (!materialize) {
          locals.set(item.id, actionParamNames[index]!);
          return f.createExpressionStatement(
            f.createConditionalExpression(
              call(member(publicOwner!.expression, 'active')),
              undefined,
              input,
              undefined,
              id('undefined')
            )
          );
        }
        locals.set(item.id, name);
        return variable(
          name,
          f.createConditionalExpression(
            call(member(publicOwner!.expression, 'active')),
            undefined,
            input,
            undefined,
            raw
          ),
          typeOf(item.type)
        );
      });
      actionPrefix.push(
        variable(
          outcomeName,
          id('undefined'),
          f.createUnionTypeNode([
            outcomeType,
            f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
          ]),
          true
        )
      );
      for (const field of facts.writes) {
        const storage = fields.get(field)!,
          before = scope.take('before'),
          stage = scope.take(storage.field.binding.name);
        actionPrefix.push(
          variable(before, storage.storage.live, typeOf(storage.field.binding.type))
        );
        actionPrefix.push(variable(stage, id(before), typeOf(storage.field.binding.type), true));
        befores.set(field, id(before));
        stages.set(field, id(stage));
        actionEnvironment.set(field, id(stage));
      }
      actionPrefix.push(variable(effectName, f.createArrayLiteralExpression(), effectsType, true));
      const commitStatements = (
        commitFields: readonly string[],
        commitEffects: readonly CommitEffect[],
        commitScope: NameAllocator
      ): ts.Statement[] => {
        const result: ts.Statement[] = [],
          deliveries: ts.Expression[] = [];
        for (const effect of commitEffects) {
          if (effect.kind !== 'emit' || effect.guard)
            reject(
              'host-lowering',
              effect.source,
              'Public transaction has an unsupported committed effect.'
            );
          const signal = signalById.get(effect.target),
            callback = actionEnvironment.get(effect.target);
          if (!signal || !callback)
            reject('ir-shape', effect.source, 'Public transaction signal has no host callback.', [
              effect.target,
            ]);
          if (signal!.type !== 'unit') {
            const valueName = commitScope.take('emitted');
            result.push(
              variable(
                valueName,
                expression(effect.value, actionEnvironment, locals),
                typeOf(signal!.type)
              )
            );
            deliveries.push(
              arrow(
                block([
                  exprStmt(
                    f.createCallChain(
                      callback!,
                      f.createToken(ts.SyntaxKind.QuestionDotToken),
                      undefined,
                      [id(valueName)]
                    )
                  ),
                ])
              )
            );
          } else {
            deliveries.push(
              arrow(
                block([
                  exprStmt(
                    f.createCallChain(
                      callback!,
                      f.createToken(ts.SyntaxKind.QuestionDotToken),
                      undefined,
                      []
                    )
                  ),
                ])
              )
            );
          }
        }
        for (const field of commitFields) {
          const stage = stages.get(field);
          if (!stage)
            reject('ir-shape', ir.source, 'Public transaction commit has no staged field.', [
              field,
            ]);
          result.push(...fields.get(field)!.storage.write(stage!));
        }
        if (host.notify && commitFields.length) {
          const changed = commitFields.map((field) =>
            f.createPrefixUnaryExpression(
              ts.SyntaxKind.ExclamationToken,
              call(member(id('Object'), 'is'), [
                befores.get(field)!,
                fields.get(field)!.storage.live,
              ])
            )
          );
          const condition = changed.reduce<ts.Expression>(
            (left, right) => f.createBinaryExpression(left, ts.SyntaxKind.BarBarToken, right),
            changed.shift()!
          );
          result.push(f.createIfStatement(condition, block([host.notify()])));
        }
        result.push(
          f.createExpressionStatement(
            f.createAssignment(
              id(outcomeName),
              call(sendSignals, [
                publicOwner!.expression,
                f.createSpreadElement(id(effectName)),
                ...deliveries,
              ])
            )
          ),
          f.createExpressionStatement(
            f.createAssignment(id(effectName), f.createArrayLiteralExpression())
          )
        );
        return result;
      };
      const finish = (value: Expr | undefined): readonly ts.Statement[] => {
        const result: ts.Statement[] = [];
        result.push(
          f.createIfStatement(
            f.createStrictEquality(id(outcomeName), id('undefined')),
            block([...commitStatements([...facts.writes], [], scope)])
          )
        );
        let returned: ts.Expression | undefined;
        if (value !== undefined) {
          const resultName = scope.take('result');
          result.push(
            variable(
              resultName,
              expression(value, actionEnvironment, locals),
              typeOf(fn.binding.type)
            )
          );
          returned = id(resultName);
        }
        const outcome = f.createNonNullExpression(id(outcomeName));
        result.push(
          f.createReturnStatement(
            returned === undefined ? outcome : call(actionValue, [outcome, returned])
          )
        );
        return result;
      };
      const actionBody = [
        ...actionPrefix,
        ...statements(
          fn.body,
          actionEnvironment,
          locals,
          scope,
          new Map(),
          (value) => finish(value),
          (statement) => [
            f.createThrowStatement(
              f.createNewExpression(actionFailure, undefined, [
                f.createStringLiteral(statement.reason),
                plainNode(statement.source),
              ])
            ),
          ],
          {
            set(target, value) {
              return [f.createExpressionStatement(f.createAssignment(stages.get(target)!, value))];
            },
            emit(target, value) {
              const signal = signalById.get(target);
              if (!signal) {
                reject(
                  'ir-shape',
                  fn.binding.source,
                  'Public transaction emitted an unknown signal.',
                  [target]
                );
              }
              const callback = actionEnvironment.get(target);
              if (!callback) {
                reject(
                  'ir-shape',
                  fn.binding.source,
                  'Public transaction signal has no host callback.',
                  [target]
                );
              }
              if (signal!.type !== 'unit') {
                const valueName = scope.take('emitted');
                return [
                  variable(valueName, value, typeOf(signal!.type)),
                  exprStmt(
                    call(member(id(effectName), 'push'), [
                      arrow(
                        block([
                          exprStmt(
                            f.createCallChain(
                              callback!,
                              f.createToken(ts.SyntaxKind.QuestionDotToken),
                              undefined,
                              [id(valueName)]
                            )
                          ),
                        ])
                      ),
                    ])
                  ),
                ];
              }
              return [
                exprStmt(
                  call(member(id(effectName), 'push'), [
                    arrow(
                      block([
                        exprStmt(
                          f.createCallChain(
                            callback!,
                            f.createToken(ts.SyntaxKind.QuestionDotToken),
                            undefined,
                            []
                          )
                        ),
                      ])
                    ),
                  ])
                ),
              ];
            },
            commit(statement, commitScope) {
              return commitStatements(statement.fields, statement.effects, commitScope);
            },
          }
        ),
        ...(publicTransactionCanFallThrough(fn.body) ? finish(undefined) : []),
      ];
      const actionImplementationName = names.take(`${action.name}Action`);
      fnNames.set(action.fn, actionImplementationName);
      body.push(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          actionImplementationName,
          undefined,
          actionParams,
          resultType,
          block([
            ...actionInputs,
            f.createReturnStatement(
              call(dispatchAction, [publicOwner!.expression, arrow(block(actionBody))])
            ),
          ])
        )
      );
      const actionMethod = f.createMethodDeclaration(
        undefined,
        undefined,
        propertyName(action.name),
        undefined,
        undefined,
        actionParams,
        resultType,
        block([
          f.createReturnStatement(
            call(
              id(actionImplementationName),
              actionParamNames.map((name) => id(name))
            )
          ),
        ])
      );
      handleMembers.push(
        f.createMethodSignature(
          undefined,
          propertyName(action.name),
          undefined,
          undefined,
          actionParams,
          resultType
        )
      );
      properties.push(actionMethod);
    }
    publicHandleDeclaration = f.createInterfaceDeclaration(
      [f.createModifier(ts.SyntaxKind.ExportKeyword)],
      handleTypeName,
      undefined,
      undefined,
      handleMembers
    );
    publicHandle = {
      owner: publicOwner!.expression,
      typeName: handleTypeName,
      properties,
    };
  }
  if (isPublicModule && !publicTransactionModule(unit)) {
    const action = ir.actions[0]!,
      projection = ir.projections[0]!,
      fn = functions.get(action.fn)!,
      scope = names.scope(),
      locals = new Map<string, string>(),
      actionParamNames = fn.params.map((item) => scope.take(item.name)),
      actionParams = fn.params.map((item, index) => {
        const name = actionParamNames[index]!;
        locals.set(item.id, name);
        return param(name, typeOf(item.type));
      }),
      support = (name: string, typeOnly = false) =>
        id(imports.add('@proto.ui/compiler/support/values', name, name, typeOnly)),
      actionSupport = (name: string, typeOnly = false) =>
        id(imports.add('@proto.ui/compiler/support/actions', name, name, typeOnly)),
      actionFailure = actionSupport('ActionFailure'),
      resultType = f.createTypeReferenceNode(actionSupport('ActionDispatch', true), [
        typeOf(fn.binding.type),
      ]),
      handleTypeName = names.take(`${publicName}Handle`);
    const appearanceType = f.createTypeLiteralNode([
      f.createPropertySignature(
        [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
        propertyName(projection.name),
        undefined,
        typeOf(functions.get(projection.fn)!.binding.type)
      ),
    ]);
    publicAppearance = host.appearance(appearanceType, `${publicName}.appearance`);
    const actionPrevious = new Map<string, ts.Expression>(),
      actionCaptures: ts.Statement[] = [];
    if (host.notify)
      for (const field of info.behaviors.get(fn.binding.id)!.writes) {
        const name = scope.take('before');
        actionCaptures.push(variable(name, fields.get(field)!.storage.live));
        actionPrevious.set(field, id(name));
      }
    const actionBody = [
        ...actionCaptures,
        ...statements(
          fn.body,
          publicLive,
          locals,
          scope,
          actionPrevious,
          (value) => [
            f.createReturnStatement(
              value
                ? call(actionSupport('actionValue'), [
                    actionSupport('committed'),
                    expression(value, publicLive, locals),
                  ])
                : actionSupport('committed')
            ),
          ],
          (statement) => [
            f.createThrowStatement(
              f.createNewExpression(actionFailure, undefined, [
                f.createStringLiteral(statement.reason),
                plainNode(statement.source),
              ])
            ),
          ]
        ),
      ],
      checks = fn.params.map((item, index) =>
        exprStmt(
          lowerReadValue(
            ir,
            support,
            item.type,
            id(actionParamNames[index]!),
            f.createStringLiteral(`${publicName}.${action.name}.${item.name}`),
            undefined,
            false
          )
        )
      ),
      actionMethod = f.createMethodDeclaration(
        undefined,
        undefined,
        propertyName(action.name),
        undefined,
        undefined,
        actionParams,
        resultType,
        block([
          f.createIfStatement(call(member(publicOwner!.expression, 'active')), block(checks)),
          f.createReturnStatement(
            call(actionSupport('dispatchAction'), [
              publicOwner!.expression,
              arrow(block(actionBody)),
            ])
          ),
        ])
      ),
      projectionBehavior = functions.get(projection.fn)!,
      projectionType = typeOf(projectionBehavior.binding.type),
      projectionGetter = f.createGetAccessorDeclaration(
        undefined,
        propertyName(projection.name),
        [],
        projectionType,
        block([
          exprStmt(call(member(publicOwner!.expression, 'read'))),
          f.createReturnStatement(invoke(projection.fn, [], publicLive)),
        ])
      ),
      handleMembers: ts.TypeElement[] = [
        f.createPropertySignature(
          [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
          propertyName(projection.name),
          undefined,
          projectionType
        ),
        f.createMethodSignature(
          undefined,
          propertyName(action.name),
          undefined,
          undefined,
          actionParams,
          resultType
        ),
      ];
    publicHandleDeclaration = f.createInterfaceDeclaration(
      [f.createModifier(ts.SyntaxKind.ExportKeyword)],
      handleTypeName,
      undefined,
      undefined,
      handleMembers
    );
    publicHandle = {
      owner: publicOwner!.expression,
      typeName: handleTypeName,
      properties: [projectionGetter, actionMethod],
    };
  }
  const view = (node: ViewNode): ts.Expression => {
    if (node.kind === 'text') return read(node.value);
    if (node.kind === 'slot') return host.slot();
    if (node.kind === 'child')
      throw new TypeError('Local TypeScript backend cannot construct a logical child.');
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
    if (node.kind === 'svg')
      attributes.push(
        ...node.attributes.map((attr): [string, ts.Expression] => [attr.name, read(attr.fn)])
      );
    else {
      if (node.tag === 'button') attributes.push(['type', f.createStringLiteral('button')]);
      if (node.style)
        attributes.push([
          'className',
          call(member(read(node.style), 'join'), [f.createStringLiteral(' ')]),
        ]);
      if (node === ir.view && publicAppearance)
        attributes.push([
          'style',
          f.createCallChain(
            publicAppearance,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            undefined,
            [
              f.createObjectLiteralExpression(
                ir.projections.map((item) => property(item.name, invoke(item.fn, [], rendered))),
                true
              ),
            ]
          ),
        ]);
      if (node.disabled) attributes.push(['disabled', read(node.disabled)]);
      if (node.tabIndex) attributes.push(['tabIndex', read(node.tabIndex)]);
      const action = node.activate ?? (node === ir.view ? ir.connections?.[0]?.fn : undefined);
      if (action) {
        const steps: ts.Statement[] = [];
        if (host.inactive)
          steps.push(f.createIfStatement(host.inactive, f.createReturnStatement()));
        if (node.disabled)
          steps.push(f.createIfStatement(read(node.disabled, live), f.createReturnStatement()));
        steps.push(exprStmt(invoke(action, [], live)));
        attributes.push(['onClick', arrow(block(steps))]);
      }
    }
    return host.element(
      node.tag,
      node.kind === 'svg',
      attributes,
      node.children.map((child) =>
        child.kind === 'geometry-choice' || (child.kind === 'slot' && host.flattenSlots)
          ? f.createSpreadElement(view(child))
          : view(child)
      )
    );
  };
  const renderedView = view(ir.view);
  let wrappedView = renderedView;
  if (isProviderModule) {
    const provide = ir.provides[0]!,
      key = contextKeys.get(provide.key),
      keyInfo = ir.keys.find((item) => item.binding.id === provide.key);
    if (!key || !keyInfo) throw new TypeError(`Unknown Context key ${provide.key}.`);
    const provider = host.contextProvide(
      key,
      read(provide.fn),
      `${publicName}.${keyInfo.binding.name}`
    );
    body.push(...provider.setup);
    wrappedView = provider.wrap(renderedView);
  }
  const result =
    isReadonlyModule && inputs.length
      ? call(arrow(block([...inputs, f.createReturnStatement(wrappedView)])))
      : wrappedView;
  const components = host.module(body, result, ir.view.kind === 'slot', publicHandle, lifecycle);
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
  const hostDeclarations = host.declarations?.() ?? [];
  return sourceFile(
    [
      ...imports.declarations(),
      ...hostDeclarations,
      ...lowerDataDeclarations(data),
      ...declarations,
      ...(publicHandleDeclaration ? [publicHandleDeclaration] : []),
      ...components,
      exports,
    ],
    `${publicName}${unit.description.fileExtension}`
  );
}
