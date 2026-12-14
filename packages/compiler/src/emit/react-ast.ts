/** Direct TypeScript factory lowering of the shared local-only React slice. */
import ts from 'typescript';
import { componentBodies, hasSlot, type Expr, type Stmt, type ViewNode } from '../ir.ts';
import { trivialPureValue, type LoweredUnit } from '../middle.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { ImportBag, NameAllocator, IDENT_RE } from './code-writer.ts';
import { emitFlow } from './flow.ts';
import {
  call,
  factory as f,
  identifier as id,
  lowerExpression,
  member,
  property,
  scalarType as typeOf,
  sourceFile,
} from './typescript-ast.ts';

const block = (statements: readonly ts.Statement[]) => f.createBlock(statements, true);
const exprStmt = (value: ts.Expression) => f.createExpressionStatement(value);
const param = (name: string, type: ts.TypeNode) =>
  f.createParameterDeclaration(undefined, undefined, name, undefined, type);
const variable = (name: string | ts.BindingName, value: ts.Expression) =>
  f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(name, undefined, undefined, value)],
      ts.NodeFlags.Const
    )
  );
const arrow = (value: ts.Expression | ts.Block) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, value);
const exported = [f.createModifier(ts.SyntaxKind.ExportKeyword)];

/**
 * A complete synthetic source file, including imports, interfaces, declarations, control flow and
 * native createElement calls. Returning undefined selects the existing general host realization;
 * it does not discard declarations or make a valid source program unsupported.
 */
export function lowerLocalReact(
  unit: LoweredUnit,
  componentName?: string
): ts.SourceFile | undefined {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  if (unit.description.language !== 'typescript' || unit.description.name !== 'react')
    throw new TypeError('React AST lowering requires the TypeScript React target description.');
  if (
    !info.localOnly ||
    componentBodies(ir).length !== 1 ||
    ir.types.length ||
    ir.keys.length ||
    ir.families?.length
  )
    return undefined;
  if ([...info.behaviors.values()].some((facts) => facts.capOps.size)) return undefined;

  const publicName = componentName ?? ir.name;
  if (!IDENT_RE.test(publicName))
    unsupportedHostName(
      'react',
      publicName,
      ir.source,
      'A React export requires a native identifier.',
      [ir.id]
    );
  const names = new NameAllocator();
  for (const name of ['Object', 'Number', 'String', 'BigUint64Array', 'Float64Array', 'undefined'])
    names.take(name);
  const localName = names.take(publicName),
    propsName = names.take(`${publicName}Props`);
  const imports = new ImportBag(names);
  const react = (name: string, typeOnly = false) => id(imports.add('react', name, name, typeOnly));
  const h = react('createElement');
  const hasChildren = hasSlot(ir.view);
  const props = names.take(hasChildren ? 'props' : '_props');
  const functions = new Map(
    ir.behaviors
      .filter((fn) => info.reachedBehaviors.has(fn.binding.id))
      .map((fn) => [fn.binding.id, fn])
  );
  const fnNames = new Map([...functions].map(([key, fn]) => [key, names.take(fn.binding.name)]));
  const fields = new Map(
    ir.fields.map((field) => {
      const key = field.binding.id,
        value = names.take(field.binding.name),
        written = info.writtenFields.has(key);
      return [
        key,
        {
          field,
          value,
          setter: written ? names.take(`set_${field.binding.name}`) : undefined,
          ref: written ? names.take(`${field.binding.name}Ref`) : undefined,
        },
      ] as const;
    })
  );
  const captured = (fn: string) =>
    ir.fields.filter((field) => info.behaviors.get(fn)!.reads.has(field.binding.id));
  type Environment = ReadonlyMap<string, ts.Expression>;
  const live: Environment = new Map(
    [...fields].map(([key, field]) => [
      key,
      field.ref ? member(id(field.ref), 'current') : id(field.value),
    ])
  );
  const rendered: Environment = new Map([...fields].map(([key, field]) => [key, id(field.value)]));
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
        : captured(fn).map((field) => environment.get(field.binding.id)!);
    return call(id(fnNames.get(fn)!), [...closure, ...values]);
  };
  let tokenEquality: ts.FunctionDeclaration | undefined;
  let tokenEqualityName: string | undefined;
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
        if (!result) throw new TypeError(`Unknown local React binding ${ref.id}.`);
        return result;
      },
      invoke(fn, args) {
        return invoke(fn, args, environment);
      },
      equal(expr, left, right) {
        if (expr.operandType === 'tokens') {
          if (!tokenEquality) {
            tokenEqualityName = names.take('equalTokens');
            const a = id('left'),
              b = id('right');
            const every = call(member(a, 'every'), [
              f.createArrowFunction(
                undefined,
                undefined,
                [param('value', typeOf('text')), param('index', typeOf('number'))],
                undefined,
                undefined,
                f.createBinaryExpression(
                  id('value'),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  f.createElementAccessExpression(b, id('index'))
                )
              ),
            ]);
            const equal = f.createBinaryExpression(
              f.createBinaryExpression(a, ts.SyntaxKind.EqualsEqualsEqualsToken, b),
              ts.SyntaxKind.BarBarToken,
              f.createBinaryExpression(
                f.createBinaryExpression(
                  member(a, 'length'),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  member(b, 'length')
                ),
                ts.SyntaxKind.AmpersandAmpersandToken,
                every
              )
            );
            tokenEquality = f.createFunctionDeclaration(
              undefined,
              undefined,
              tokenEqualityName,
              undefined,
              [param('left', typeOf('tokens')), param('right', typeOf('tokens'))],
              typeOf('bool'),
              block([f.createReturnStatement(equal)])
            );
          }
          return call(id(tokenEqualityName!), [left, right]);
        }
        return f.createBinaryExpression(left, ts.SyntaxKind.EqualsEqualsEqualsToken, right);
      },
      capability() {
        throw new TypeError('Local React AST received a capability without a realization.');
      },
      tagged() {
        throw new TypeError('Local React AST received an undeclared data type.');
      },
    });
  const statements = (
    list: readonly Stmt[],
    environment: Environment,
    locals: Map<string, string>,
    scope: NameAllocator,
    labels: ReadonlyMap<string, string> = new Map()
  ): ts.Statement[] => {
    type Context = {
      output: ts.Statement[];
      locals: Map<string, string>;
      scope: NameAllocator;
      labels: ReadonlyMap<string, string>;
    };
    const output: ts.Statement[] = [];
    const child = (ctx: Context): Context => ({
      ...ctx,
      output: [],
      locals: new Map(ctx.locals),
      scope: ctx.scope.scope(),
    });
    emitFlow<Context, never>(
      list,
      { output, locals, scope, labels },
      {
        leaf: (stmt, { output, locals, scope, labels }) => {
          const ex = (value: Expr) => expression(value, environment, locals);
          switch (stmt.kind) {
            case 'let': {
              const value = ex(stmt.value),
                name = scope.take(stmt.binding.name);
              locals.set(stmt.binding.id, name);
              output.push(variable(name, value));
              break;
            }
            case 'return':
              output.push(f.createReturnStatement(stmt.value && ex(stmt.value)));
              break;
            case 'exit': {
              const label = labels.get(stmt.label);
              if (!label)
                reject('host-lowering', stmt.source, `Unknown helper exit ${stmt.label}.`);
              output.push(f.createBreakStatement(id(label)));
              break;
            }
            case 'set': {
              const field = fields.get(stmt.target)!;
              const assign = f.createBinaryExpression(
                member(id(field.ref!), 'current'),
                ts.SyntaxKind.EqualsToken,
                ex(stmt.value)
              );
              output.push(exprStmt(call(id(field.setter!), [assign])));
              break;
            }
            case 'call':
              if (stmt.effect)
                reject(
                  'host-lowering',
                  stmt.source,
                  'Local React AST cannot retain unresolved action effects.'
                );
              output.push(exprStmt(invoke(stmt.fn, stmt.args.map(ex), environment)));
              break;
            case 'commit':
              if (stmt.effects.length)
                reject(
                  'host-lowering',
                  stmt.source,
                  'Local React AST cannot discard segment effects.'
                );
              break;
            default:
              reject(
                'host-lowering',
                stmt.source,
                `Local React AST has no ${stmt.kind} realization.`
              );
          }
        },
        scope: (stmt, ctx, body) => {
          const label = ctx.scope.take(stmt.label);
          const inner = { ...child(ctx), labels: new Map(ctx.labels).set(stmt.label, label) };
          body(stmt.body, inner);
          ctx.output.push(f.createLabeledStatement(id(label), block(inner.output)));
          return false;
        },
        branch: (stmt, ctx, _split, _join, arm) => {
          if (stmt.kind !== 'if')
            reject(
              'host-lowering',
              stmt.source,
              `Local React AST has no ${stmt.kind} realization.`
            );
          const test = expression(stmt.test, environment, ctx.locals);
          const left = child(ctx),
            right = child(ctx);
          arm(stmt.then, left);
          if (stmt.else.length) arm(stmt.else, right);
          ctx.output.push(
            f.createIfStatement(
              test,
              block(left.output),
              stmt.else.length ? block(right.output) : undefined
            )
          );
          return false;
        },
      }
    );
    return output;
  };
  const declarations: ts.Statement[] = [];
  for (const fn of functions.values()) {
    if (fn.phase === 'action' || trivialPureValue(fn)) continue;
    const scope = names.scope(),
      environment = new Map<string, ts.Expression>(),
      locals = new Map<string, string>();
    const parameters = captured(fn.binding.id).map((field) => {
      const name = scope.take(field.binding.name);
      environment.set(field.binding.id, id(name));
      return param(name, typeOf(field.binding.type));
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
  for (const field of fields.values()) {
    const bindings = [field.value, ...(field.setter ? [field.setter] : [])].map((name) =>
      f.createBindingElement(undefined, undefined, name)
    );
    body.push(
      variable(
        f.createArrayBindingPattern(bindings),
        f.createCallExpression(
          react('useState'),
          [typeOf(field.field.binding.type)],
          [arrow(invoke(field.field.init, [], live))]
        )
      )
    );
    if (field.ref) body.push(variable(field.ref, call(react('useRef'), [id(field.value)])));
  }
  for (const fn of functions.values()) {
    if (fn.phase !== 'action') continue;
    body.push(
      f.createFunctionDeclaration(
        undefined,
        undefined,
        fnNames.get(fn.binding.id)!,
        undefined,
        [],
        typeOf(fn.binding.type),
        block(statements(fn.body, live, new Map(), names.scope()))
      )
    );
  }
  const read = (fn: string, environment = rendered) => invoke(fn, [], environment);
  const view = (node: ViewNode): ts.Expression => {
    if (node.kind === 'text') return read(node.value);
    if (node.kind === 'slot') return member(id(props), 'children');
    if (node.kind === 'child')
      throw new TypeError('Local React AST cannot construct a logical child.');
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
    const attributes: ts.ObjectLiteralElementLike[] = [];
    if (node.kind === 'svg')
      attributes.push(...node.attributes.map((attr) => property(attr.name, read(attr.fn))));
    else {
      if (node.tag === 'button') attributes.push(property('type', f.createStringLiteral('button')));
      if (node.style)
        attributes.push(
          property(
            'className',
            call(member(read(node.style), 'join'), [f.createStringLiteral(' ')])
          )
        );
      if (node.disabled) attributes.push(property('disabled', read(node.disabled)));
      if (node.tabIndex) attributes.push(property('tabIndex', read(node.tabIndex)));
      const action = node.activate ?? (node === ir.view ? ir.connections?.[0]?.fn : undefined);
      if (action) {
        const steps: ts.Statement[] = [];
        if (node.disabled)
          steps.push(f.createIfStatement(read(node.disabled, live), f.createReturnStatement()));
        steps.push(exprStmt(invoke(action, [], live)));
        attributes.push(property('onClick', arrow(block(steps))));
      }
    }
    return call(h, [
      f.createStringLiteral(node.tag),
      attributes.length ? f.createObjectLiteralExpression(attributes, true) : f.createNull(),
      ...node.children.map((child) =>
        child.kind === 'geometry-choice' ? f.createSpreadElement(view(child)) : view(child)
      ),
    ]);
  };
  const returned = view(ir.view);
  body.push(f.createReturnStatement(returned));
  const propsInterface = f.createInterfaceDeclaration(
    exported,
    propsName,
    undefined,
    undefined,
    hasChildren
      ? [
          f.createPropertySignature(
            [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
            'children',
            f.createToken(ts.SyntaxKind.QuestionToken),
            f.createTypeReferenceNode(react('ReactNode', true))
          ),
        ]
      : []
  );
  const component = f.createFunctionDeclaration(
    undefined,
    undefined,
    localName,
    undefined,
    [param(props, f.createTypeReferenceNode(propsName))],
    undefined,
    block(body)
  );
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
  return sourceFile(
    [
      ...imports.declarations(),
      propsInterface,
      ...(tokenEquality ? [tokenEquality] : []),
      ...declarations,
      component,
      exports,
    ],
    `${publicName}${unit.description.fileExtension}`
  );
}
