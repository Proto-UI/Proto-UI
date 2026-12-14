/** Complete native TypeScript modules for the checked local component slice. */
import ts from 'typescript';
import {
  componentBodies,
  hasSlot,
  viewNodes,
  lookupDataType,
  type Expr,
  type Binding,
  type Stmt,
  type ViewNode,
  type ValueType,
} from '../ir.ts';
import { trivialPureValue, type LoweredUnit } from '../middle.ts';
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
  sourceFile,
  literalNode,
  textType,
} from './typescript-ast.ts';
import {
  allocDataUsage,
  tsTypeNode,
  lowerEquality,
  lowerDataDeclarations,
  type DataContext,
} from './typescript-data.ts';
import { inputShape, lowerInputRead } from './typescript-input.ts';

const exprStmt = (value: ts.Expression) => f.createExpressionStatement(value);
const arrow = (value: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, value);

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
export interface LocalHost {
  input(spec: NativeInput): ts.Expression;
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
  declarations?: () => readonly ts.Statement[];
  /** Assemble only the native lifecycle/module shell around already compiled nodes. */
  module(
    body: readonly ts.Statement[],
    view: ts.Expression,
    rootSlot: boolean
  ): readonly ts.Statement[];
}
export type LocalHostBinding = (context: LocalHostContext) => LocalHost;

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

/** Admission belongs to the shared language path, not a host binding. */
export function supportsLocalModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  return (
    unit.description.language === 'typescript' &&
    (info.localOnly || readonlyInputModule(unit)) &&
    componentBodies(ir).length === 1 &&
    !ir.types.some((type) => type.kind === 'part' || type.kind === 'parts') &&
    !ir.keys.length &&
    !ir.families?.length &&
    !unit.reachedExterns.length &&
    ![...info.behaviors.values()].some((facts) => facts.capOps.size)
  );
}

export function lowerLocalModule(
  unit: LoweredUnit,
  bindHost: LocalHostBinding,
  options: { publicName?: string; localName?: string; trustedHostTypes?: boolean } = {}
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
  const data: DataContext = {
    ir,
    dataUsage: allocDataUsage(ir, names),
    needSameTokens: false,
    needTextFold: false,
    needTextContains: false,
    sameTokensName: names.take('sameTokens'),
  };
  const typeOf = (type: ValueType) => tsTypeNode(data, type);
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
    inputPlaces.set(input.id, id(name));
  }
  const bindings: readonly Binding[] = [...ir.props, ...ir.fields.map((field) => field.binding)];
  const captured = (fn: string) =>
    bindings.filter((binding) => info.behaviors.get(fn)!.reads.has(binding.id));
  type Environment = ReadonlyMap<string, ts.Expression>;
  const live: Environment = new Map([
    ...inputPlaces,
    ...[...fields].map(([key, field]) => [key, field.storage.live] as const),
  ]);
  const rendered: Environment = new Map([
    ...inputPlaces,
    ...[...fields].map(([key, field]) => [key, field.storage.rendered] as const),
  ]);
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
        if (ref.kind === 'ref') return id(locals.get(ref.id)!);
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
    previous: ReadonlyMap<string, ts.Expression> = new Map()
  ): ts.Statement[] => {
    const ex = (value: Expr) => expression(value, environment, locals);
    return lowerTsStatements(list, scope, {
      expression: ex,
      bind: (binding, name) => locals.set(binding.id, name),
      labelHint: (label) => label,
      leaf: (stmt) => {
        if (stmt.kind === 'set') return fields.get(stmt.target)!.storage.write(ex(stmt.value));
        if (stmt.kind === 'call' && !stmt.effect)
          return [exprStmt(invoke(stmt.fn, stmt.args.map(ex), environment))];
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
    }).nodes;
  };
  const declarations: ts.Statement[] = [];
  for (const fn of functions.values()) {
    if (fn.phase === 'action' || trivialPureValue(fn)) continue;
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
  const body: ts.Statement[] = [];
  for (const field of fields.values())
    body.push(...field.storage.initialize(invoke(field.field.init, [], live)));
  for (const fn of functions.values()) {
    if (fn.phase !== 'action') continue;
    const scope = names.scope(),
      previous = new Map<string, ts.Expression>(),
      captures: ts.Statement[] = [];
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
        block([...captures, ...statements(fn.body, live, new Map(), scope, previous)])
      )
    );
  }
  const read = (fn: string, environment = rendered) => invoke(fn, [], environment);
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
  const result = inputs.length
    ? call(arrow(block([...inputs, f.createReturnStatement(renderedView)])))
    : renderedView;
  const components = host.module(body, result, ir.view.kind === 'slot');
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
