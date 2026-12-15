/** Complete native TypeScript modules for the checked local component slice. */
import ts from 'typescript';
import {
  componentBodies,
  hasSlot,
  viewNodes,
  lookupDataType,
  type Expr,
  type Binding,
  type ContextKeyIR,
  type Stmt,
  type CommitEffect,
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
  readonlyField,
  sourceFile,
  literalNode,
  plainNode,
  textType,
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
import { SCALAR_READ, inputShape, lowerInputRead } from './typescript-input.ts';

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
  hasOwner: boolean;
  trustedHostTypes: boolean;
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
  bind: { name: string; initializer: ts.Expression } | undefined;
  created: readonly ts.Statement[];
  retire: readonly ts.Statement[];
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
  /** Owner lease for public projections and dispatch. */
  publicOwner: {
    expression: ts.Identifier;
    initialize(inputs: ts.Expression, reader: ts.Expression): readonly ts.Statement[];
  };
  stable(name: string, initializer: ts.Expression): ts.Statement;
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

function publicTransactionModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  // The checked execution plan owns staging and failure. The host supplies
  // storage, a stable lease and a single physical root for view retirement.
  return (
    !info.localOnly &&
    Boolean(
      ir.projections.length ||
      ir.actions.length ||
      ir.created.length ||
      ir.unmounted?.length ||
      ir.tasks.length
    ) &&
    ir.view.kind === 'element' &&
    !ir.consumes.length &&
    !ir.provides.length &&
    !ir.capabilities.length &&
    !ir.observers?.length &&
    !ir.connections?.length &&
    !ir.controlled?.length &&
    !ir.props.some((p) => p.controlMode) &&
    ir.tasks.every(({ fn }) => {
      const facts = info.behaviors.get(fn)!;
      return (
        facts.task &&
        [...facts.awaits].every((key) => {
          const extern = ir.externs.find((ext) => ext.binding.id === key)!;
          return (
            extern.intrinsic === 'delay' &&
            extern.params.length === 1 &&
            extern.targets.includes(unit.target)
          );
        })
      );
    }) &&
    ir.behaviors.every(
      (fn) =>
        fn.phase !== 'action' ||
        !info.reachedBehaviors.has(fn.binding.id) ||
        info.behaviors.get(fn.binding.id)!.execution.resolved
    ) &&
    [...viewNodes(ir.view)].every((node) => node.kind === 'text' || node.kind === 'element')
  );
}

/** Admission belongs to the shared language path, not a host binding. */
export function supportsLocalModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!,
    contextModule = contextConsumerModule(unit),
    providerModule = contextProviderModule(unit);
  return (
    unit.description.language === 'typescript' &&
    (info.localOnly ||
      readonlyInputModule(unit) ||
      publicTransactionModule(unit) ||
      contextModule ||
      providerModule) &&
    componentBodies(ir).length === 1 &&
    !ir.types.some((type) => type.kind === 'part' || type.kind === 'parts') &&
    (contextModule || providerModule || !ir.keys.length) &&
    !ir.families?.length &&
    !unit.reachedExterns.length &&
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
  } = {}
): ts.SourceFile | undefined {
  if (!supportsLocalModule(unit)) return undefined;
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
  for (const name of [
    'Object',
    'Number',
    'String',
    'BigUint64Array',
    'Float64Array',
    'undefined',
    'ReturnType',
    'AbortSignal',
    'HTMLElement',
  ])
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
  const isPublicModule = publicTransactionModule(unit);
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
    hasOwner: isPublicModule,
    trustedHostTypes: options.trustedHostTypes ?? false,
  });
  const isReadonlyModule = readonlyInputModule(unit),
    isContextModule = contextConsumerModule(unit),
    isProviderModule = contextProviderModule(unit),
    publicOwner = isPublicModule ? host.publicOwner : undefined;
  const data: DataContext = {
    ir,
    dataUsage: allocDataUsage(ir, names),
    needSameTokens: false,
    needTextFold: false,
    needTextContains: false,
    sameTokensName: names.take('sameTokens'),
  };
  const typeOf = (type: ValueType) => tsTypeNode(data, type);
  const support = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  const readValue = moduleValueReader(data, support);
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
    contextKeys.set(key.binding.id, host.contextKey(key, typeOf(key.binding.type), check, same));
  }
  const functions = new Map(
    ir.behaviors
      .filter((fn) => info.reachedBehaviors.has(fn.binding.id))
      .map((fn) => [fn.binding.id, fn])
  );
  const fnNames = new Map([...functions].map(([key, fn]) => [key, names.take(fn.binding.name)]));
  const grouped = new Set(isPublicModule ? info.publicationCells.flat() : []);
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
      support,
      options.trustedHostTypes ?? false,
      host.inputAbsence,
      host.hasOwnInput?.(input.name),
      readValue
    );
    inputs.push(variable(name, value));
    inputReads.set(input.id, value);
    inputPlaces.set(input.id, id(name));
  }
  const liveHostInputs = publicOwner && host.inputAbsence === 'defined-value' && ir.props.length;
  const renderInputs = names.take('$renderInputs');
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
    let key = names.take(`$signal_${signal.name}`);
    while (ir.props.some((p) => p.name === key)) key = names.take(`$signal_${signal.name}`);
    signalKeys.set(signal.id, key);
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
    ...(host.inputAbsence === 'own-property' || isReadonlyModule ? inputPlaces : inputReads),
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
      prepared(ref) {
        const slot = locals.get(ref.slot);
        if (!slot) reject('ir-shape', ir.source, 'Prepared operand has no local slot.');
        return f.createElementAccessExpression(f.createNonNullExpression(id(slot)), ref.index);
      },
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
        return lowerCheckedEquality(data, unit, expr, left, right);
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
      commit?: (
        statement: Extract<Stmt, { kind: 'commit' }>,
        scope: NameAllocator
      ) => readonly ts.Statement[];
      task?: {
        plan: TaskPlan;
        view: string;
        control: string;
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
      typeOf,
      localName: (key) => locals.get(key),
      bind: (binding, name) => locals.set(binding.id, name),
      labelHint: (label) => label,
      leaf: (stmt, inner) => {
        if (stmt.kind === 'set')
          return extensions.set
            ? extensions.set(stmt.target, ex(stmt.value), inner)
            : fields.get(stmt.target)!.storage.write(ex(stmt.value));
        if (stmt.kind === 'call') {
          const args = stmt.args.map(ex);
          if (!stmt.effect) return [exprStmt(invoke(stmt.fn, args, environment))];
        }
        if (stmt.kind === 'fail' && failure) return failure(stmt);
        if (stmt.kind === 'commit' && extensions.commit) return extensions.commit(stmt, inner);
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
      ret: returnValue,
      ...(extensions.task ? { task: extensions.task } : {}),
    }).nodes;
  };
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
  const body: ts.Statement[] = isReadonlyModule || liveHostInputs ? [] : [...inputs];
  if (publicOwner) {
    body.push(...publicOwner.initialize(inputSnapshot, inputReader));
    if (liveHostInputs) {
      const initial = names.take('$initialInputs');
      body.push(variable(initial, call(member(publicOwner.expression, 'read'))));
      for (const input of ir.props) {
        live.set(input.id, member(id(initial), input.name));
        rendered.set(input.id, member(id(renderInputs), input.name));
      }
    }
  }
  if (isContextModule) body.push(...contextReads);
  for (const field of fields.values())
    body.push(...field.storage.initialize(invoke(field.field.init, [], live)));
  // Initializers above see only preceding fields. Once they have run, replace
  // co-published places with members of the middle end's atomic storage cells.
  const cells = new Map<string, { storage: LocalStorage; keys: readonly string[] }>();
  const record = (keys: readonly string[], value: (key: string) => ts.Expression) =>
    call(member(id('Object'), 'freeze'), [
      f.createObjectLiteralExpression(keys.map((key) => property(key, value(key)))),
    ]);
  if (isPublicModule)
    for (const keys of info.publicationCells) {
      const type = f.createTypeLiteralNode(
        keys.map((key) => readonlyField(key, typeOf(fields.get(key)!.field.binding.type)))
      );
      const storage = host.storage(names.take('stateCell'), type, true, 'stateCell');
      body.push(...storage.initialize(record(keys, (key) => live.get(key)!)));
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
        const next = record(cell.keys, (key) =>
          pending.has(key) ? values.get(key)! : live.get(key)!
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
      f.createFunctionDeclaration(
        undefined,
        undefined,
        fnNames.get(fn.binding.id)!,
        undefined,
        [],
        typeOf(fn.binding.type),
        block([...captures, ...statements(fn.body, live, locals, scope, previous)])
      )
    );
  }
  let lifecycle: NativeLifecycle | undefined;
  const read = (fn: string, environment = rendered) => invoke(fn, [], environment);
  let accepted = live;
  const current = names.take('$inputs');
  const actions = (name: string, typeOnly = false) =>
    id(imports.add('@proto.ui/compiler/support/actions', name, name, typeOnly));
  let publicHandle: LocalPublicHandle | undefined, publicAppearance: ts.Expression | undefined;
  if (publicOwner) {
    const owner = publicOwner.expression,
      handleTypeName = names.take(`${publicName}Handle`),
      projectionName = names.take(`${publicName}Projection`),
      exported = [f.createModifier(ts.SyntaxKind.ExportKeyword)],
      handleMembers: ts.TypeElement[] = [],
      properties: ts.ObjectLiteralElementLike[] = [],
      signalById = new Map(ir.signals.map((signal) => [signal.id, signal] as const)),
      snapshot = new Map(live);
    accepted = snapshot;
    for (const input of ir.props) snapshot.set(input.id, member(id(current), input.name));
    const taskSupport = (name: string, typeOnly = false) =>
      id(imports.add('@proto.ui/compiler/support/owned-tasks', name, name, typeOnly));
    const groups = new Map(
      ir.tasks.map(({ fn }) => [fn, id(names.take(`$${functions.get(fn)!.binding.name}Tasks`))])
    );
    const deliver = (
      effects: readonly CommitEffect[],
      environment: Environment,
      locals: Map<string, string>,
      scope: NameAllocator
    ) => {
      if (!effects.length) return actions('committed');
      return call(actions('sendSignals'), [
        owner,
        ...effects.map((effect) => {
          const slot = effect.guard === undefined ? undefined : locals.get(effect.guard),
            prepared = slot && scope.take('prepared'),
            bindings = prepared ? new Map(locals).set(effect.guard!, prepared) : locals,
            ex = (value: Expr) => expression(value, environment, bindings);
          let operation: ts.Expression;
          if (effect.kind === 'emit') {
            const callback = member(id(current), signalKeys.get(effect.target)!);
            operation = f.createCallChain(
              callback,
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              undefined,
              signalById.get(effect.target)!.type === 'unit' ? [] : [ex(effect.value)]
            );
          } else {
            if (effect.effect === 'cap')
              reject(
                'host-lowering',
                effect.source,
                'A capability requires a native host binding.'
              );
            const group = groups.get(effect.fn)!,
              after = scope.take('$afterCommit'),
              issue = functionArrow([param(after)], call(id(after))),
              view = scope.take('$view'),
              control = scope.take('$task');
            operation = call(
              member(group, effect.effect),
              effect.effect === 'cancel'
                ? [issue]
                : [
                    issue,
                    functionArrow(
                      [param(view), param(control)],
                      call(id(fnNames.get(effect.fn)!), [
                        id(view),
                        id(control),
                        ...effect.args.map(ex),
                      ])
                    ),
                    taskSupport('observeNativeTask'),
                  ]
            );
          }
          const callback = functionArrow(
            effect.kind === 'emit' ? [param(current)] : [],
            prepared
              ? block([
                  variable(prepared, f.createNonNullExpression(id(slot!))),
                  exprStmt(f.createAssignment(id(slot!), id('undefined'))),
                  exprStmt(operation),
                ])
              : operation
          );
          return slot
            ? f.createConditionalExpression(
                f.createStrictEquality(id(slot), id('undefined')),
                undefined,
                id('undefined'),
                undefined,
                callback
              )
            : callback;
        }),
      ]);
    };
    const viewGroups: ts.Statement[] = [],
      retire: ts.Statement[] = [],
      signal = names.take('$signal');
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
        for (const input of ir.props)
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
        undefined,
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
          commit(boundary, inner) {
            const index = plan.publicationIndex.get(boundary);
            if (index === undefined)
              reject(
                'ir-shape',
                boundary.source,
                'Task commit has no middle-end publication plan.'
              );
            const result = publish(plan.publications[index]!, environment);
            if (boundary.effects.length)
              result.push(
                exprStmt(
                  f.createAssignment(output!, deliver(boundary.effects, environment, locals, inner))
                )
              );
            return result;
          },
          task: {
            plan,
            view,
            control,
            discard: scope.take('$discard'),
            joinSignature: () => ({ parameters: params, type: exitType }),
            command(statement) {
              const op = call(taskSupport('ownedDelay'), [
                ...statement.args.map((value) => expression(value, environment, locals)),
                id(signal),
              ]);
              return {
                before: [],
                operation: functionArrow(
                  [param(signal, f.createTypeReferenceNode('AbortSignal'))],
                  op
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
          [...params, ...args],
          exitType,
          block(taskBody)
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
    const readOwner = () => call(member(owner, 'read'));
    const projectionFields = ir.projections.map(({ name, fn }) => {
      const type = typeOf(functions.get(fn)!.binding.type);
      properties.push(
        f.createGetAccessorDeclaration(
          undefined,
          propertyName(name),
          [],
          type,
          block([
            info.behaviors.get(fn)!.readsInputs
              ? variable(current, readOwner())
              : exprStmt(readOwner()),
            f.createReturnStatement(invoke(fn, [], snapshot)),
          ])
        )
      );
      return readonlyField(name, type);
    });
    if (ir.projections.length || ir.actions.length)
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
      publicAppearance = host.appearance(
        f.createTypeReferenceNode(projectionName),
        `${publicName}.appearance`
      );
    for (const fn of functions.values()) {
      if (fn.phase !== 'action') continue;
      const key = fn.binding.id,
        facts = info.behaviors.get(key)!,
        { stageWrites, reenter } = facts.execution,
        scope = names.scope(),
        locals = new Map<string, string>(),
        environment = new Map(snapshot),
        result = typeOf(fn.binding.type),
        resultType = f.createTypeReferenceNode(actions('ActionResult', true), [result]),
        dispatchType = f.createTypeReferenceNode(actions('ActionDispatch', true), [result]),
        prefix: ts.Statement[] = [],
        actionBody: ts.Statement[] = [],
        stages = new Map<string, ts.Expression>();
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
      if (cleanup)
        params.push(
          f.createParameterDeclaration(
            undefined,
            undefined,
            cleanup,
            undefined,
            undefined,
            actions('dispatchAction')
          )
        );
      if (stageWrites)
        for (const field of facts.writes) {
          const binding = fields.get(field)!.field.binding,
            name = scope.take(binding.name);
          actionBody.push(variable(name, live.get(field)!, typeOf(binding.type), true));
          stages.set(field, id(name));
          environment.set(field, id(name));
        }
      // resolveSegments captures return/effect operands at their source sites and
      // places a commit immediately before each successful return, including fallthrough.
      let outcome: ts.Expression;
      actionBody.push(
        ...statements(
          fn.body,
          environment,
          locals,
          scope,
          new Map(),
          (value) => [
            f.createReturnStatement(
              value
                ? call(actions('actionValue'), [outcome, expression(value, environment, locals)])
                : outcome
            ),
          ],
          (failure) => [
            f.createReturnStatement(
              plainNode({ status: 'failed', reason: failure.reason, source: failure.source })
            ),
          ],
          {
            set(target, value) {
              const stage = stages.get(target);
              return stage
                ? [exprStmt(f.createAssignment(stage, value))]
                : cells.has(target)
                  ? publish([target], new Map([[target, value]]))
                  : fields.get(target)!.storage.write(value);
            },
            commit(boundary, inner) {
              outcome = deliver(boundary.effects, environment, locals, inner);
              return stageWrites ? publish(boundary.fields, stages) : [];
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
        resultType,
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
        f.createFunctionDeclaration(
          undefined,
          undefined,
          fnNames.get(key)!,
          undefined,
          params,
          dispatchType,
          block(prefix)
        )
      );
    }
    if (ir.projections.length || ir.actions.length) {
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
    const created = ir.created.map((key) =>
      exprStmt(call(actions('observeNativeAction'), [call(id(fnNames.get(key)!))]))
    );
    const cleanup =
      ir.unmounted?.map((key) => call(id(fnNames.get(key)!), [actions('dispatchViewCleanup')])) ??
      [];
    const bind =
      viewGroups.length || cleanup.length
        ? {
            name: names.take('$bindView'),
            initializer: call(
              id(imports.add('@proto.ui/compiler/support/elements', 'bindViewEpoch')),
              [
                viewGroups.length
                  ? functionArrow([param(names.take('_root')), param(signal)], block(viewGroups))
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
    if (node === ir.view && lifecycle?.bind) attributes.push(['ref', id(lifecycle.bind.name)]);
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
      const action = node.activate ?? (node === ir.view ? ir.connections?.[0]?.fn : undefined);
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
          exprStmt(publicOwner ? call(actions('observeNativeAction'), [dispatch]) : dispatch)
        );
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
  const renderSetup =
    liveHostInputs && publicOwner
      ? [variable(renderInputs, call(member(publicOwner.expression, 'read')))]
      : isReadonlyModule
        ? inputs
        : [];
  const result = renderSetup.length
    ? call(arrow(block([...renderSetup, f.createReturnStatement(wrappedView)])))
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
      ...components,
      exports,
    ],
    `${publicName}${unit.description.fileExtension}`
  );
}
