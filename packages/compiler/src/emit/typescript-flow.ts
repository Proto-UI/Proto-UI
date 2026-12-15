/** TypeScript statement construction over the single checked structural traversal.
 * No CodeWriter, framework names or whole-source parsing in the language backend. */
import ts from 'typescript';
import type { Binding, Expr, Stmt, ValueType } from '../ir.ts';
import type { TaskPlan } from '../middle.ts';
import { reject } from '../targets/validate.ts';
import type { NameAllocator } from './code-writer.ts';
import { emitFlow, type FlowAwait, type FlowLeaf } from './flow.ts';
import { call, factory as f, identifier as id, member } from './typescript-ast.ts';

export const tsBlock = (statements: readonly ts.Statement[]) => f.createBlock(statements, true);
export const tsVariable = (
  name: string | ts.BindingName,
  value?: ts.Expression,
  type?: ts.TypeNode,
  mutable = false
) =>
  f.createVariableStatement(
    undefined,
    f.createVariableDeclarationList(
      [f.createVariableDeclaration(name, undefined, type, value)],
      mutable ? ts.NodeFlags.Let : ts.NodeFlags.Const
    )
  );
export const tsParam = (name: string, type?: ts.TypeNode) =>
  f.createParameterDeclaration(undefined, undefined, name, undefined, type);
const statement = f.createExpressionStatement;
const assign = (left: ts.Expression, right: ts.Expression) =>
  statement(f.createAssignment(left, right));
const arrow = (
  parameters: readonly ts.ParameterDeclaration[],
  body: readonly ts.Statement[],
  type?: ts.TypeNode
) => f.createArrowFunction(undefined, undefined, parameters, type, undefined, tsBlock(body));

export interface TsTaskNodes {
  readonly plan: TaskPlan;
  readonly view: string;
  readonly control: string;
  readonly rebind?: boolean;
  readonly done?: ts.Expression;
  readonly joinSignature: () => {
    parameters: readonly ts.ParameterDeclaration[];
    type?: ts.TypeNode;
  };
  readonly command: (
    statement: FlowAwait,
    scope: NameAllocator,
    expression: TsFlowBindings['expression']
  ) => {
    readonly before: readonly ts.Statement[];
    readonly operation: ts.Expression;
  };
}
interface TsFlowBindings {
  readonly expression: (value: Expr) => ts.Expression;
  readonly typeOf: (type: ValueType) => ts.TypeNode;
  readonly bind: (binding: Binding | Extract<Stmt, { kind: 'effect-slot' }>, name: string) => void;
  readonly localName: (id: string) => string | undefined;
  readonly leaf: (statement: FlowLeaf, scope: NameAllocator) => readonly ts.Statement[];
  readonly ret?: (value: Expr | undefined) => readonly ts.Statement[];
  readonly labelHint?: (label: string) => string;
  readonly task?: TsTaskNodes;
}

export function lowerTsStatements(
  list: readonly Stmt[],
  scope: NameAllocator,
  bindings: TsFlowBindings
): { nodes: ts.Statement[]; terminal: boolean } {
  type Context = { nodes: ts.Statement[]; scope: NameAllocator };
  const nodes: ts.Statement[] = [],
    labels = new Map<string, string>();
  const ex = bindings.expression,
    task = bindings.task;
  const child = (ctx: Context): Context => ({ nodes: [], scope: ctx.scope.scope() });
  const bind = (ctx: Context, binding: Binding, value: ts.Expression, type?: ts.TypeNode) => {
    const name = ctx.scope.take(binding.name);
    bindings.bind(binding, name);
    ctx.nodes.push(tsVariable(name, value, type));
  };
  const rebind = (ctx: Context) => {
    if (task!.rebind)
      ctx.nodes.push(assign(id(task!.view), id('$nv')), assign(id(task!.control), id('$nt')));
  };
  const finish = (ctx: Context, join?: string) =>
    ctx.nodes.push(
      f.createReturnStatement(
        join
          ? call(id(join), [id(task!.view), id(task!.control)])
          : call(member(id(task!.control), 'complete'), [task!.done ?? id('undefined')])
      )
    );
  const terminal = emitFlow<Context, string>(
    list,
    { nodes, scope },
    {
      leaf: (s, ctx) => {
        if (s.kind === 'let') {
          // Preserve checked scalar domains for constant switch subjects. Tag aliases
          // must keep their inferred discriminant so payload access still narrows.
          const type =
            s.value.kind === 'lit' && s.value.value.kind !== 'tokens'
              ? bindings.typeOf(s.binding.type)
              : undefined;
          bind(ctx, s.binding, ex(s.value), type);
        } else if (s.kind === 'effect-slot') {
          const name = ctx.scope.take(s.name);
          bindings.bind(s, name);
          ctx.nodes.push(
            tsVariable(
              name,
              undefined,
              f.createUnionTypeNode([
                f.createTupleTypeNode(s.operands.map(bindings.typeOf)),
                f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
              ]),
              true
            )
          );
        } else if (s.kind === 'prepare') {
          ctx.nodes.push(
            assign(
              id(bindings.localName(s.slot)!),
              f.createArrayLiteralExpression(s.values.map(ex))
            )
          );
        } else if (s.kind === 'return') {
          if (task)
            ctx.nodes.push(
              f.createReturnStatement(
                call(member(id(task!.control), 'complete'), [
                  s.value ? ex(s.value) : id('undefined'),
                ])
              )
            );
          else if (bindings.ret) ctx.nodes.push(...bindings.ret(s.value));
          else ctx.nodes.push(f.createReturnStatement(s.value ? ex(s.value) : undefined));
        } else if (s.kind === 'exit') {
          const label = labels.get(s.label);
          if (!label) reject('ir-shape', s.source, 'Helper exit has no local label.');
          ctx.nodes.push(f.createBreakStatement(id(label)));
        } else ctx.nodes.push(...bindings.leaf(s, ctx.scope));
      },
      scope: (s, ctx, body) => {
        const label = ctx.scope.take(bindings.labelHint?.(s.label) ?? 'helper');
        const inner = child(ctx);
        labels.set(s.label, label);
        try {
          body(s.body, inner);
        } finally {
          labels.delete(s.label);
        }
        ctx.nodes.push(f.createLabeledStatement(id(label), tsBlock(inner.nodes)));
        return false;
      },
      branch: (s, ctx, split, join, arm) => {
        if (s.kind === 'if') {
          const test = ex(s.test),
            left = child(ctx),
            right = child(ctx);
          arm(s.then, left);
          if (s.else.length || split) arm(s.else, right);
          ctx.nodes.push(
            f.createIfStatement(
              test,
              tsBlock(left.nodes),
              s.else.length || split ? tsBlock(right.nodes) : undefined
            )
          );
        } else {
          const name = s.value.kind === 'ref' ? undefined : ctx.scope.take('matched');
          const subject = name ? id(name) : ex(s.value);
          if (name) ctx.nodes.push(tsVariable(name, ex(s.value)));
          if (s.mode === 'presence') {
            const present = s.cases.find((c) => c.tag === 'present'),
              omitted = s.cases.find((c) => c.tag === 'omitted');
            const left = child(ctx),
              right = child(ctx);
            if (present?.binding) bind(left, present.binding, member(subject, 'value'));
            arm(present?.body ?? [], left);
            if (omitted?.body.length || split) arm(omitted?.body ?? [], right);
            ctx.nodes.push(
              f.createIfStatement(
                f.createBinaryExpression(
                  member(subject, 'kind'),
                  ts.SyntaxKind.EqualsEqualsEqualsToken,
                  f.createStringLiteral('present')
                ),
                tsBlock(left.nodes),
                omitted?.body.length || split ? tsBlock(right.nodes) : undefined
              )
            );
          } else {
            const cases = s.cases.map((entry) => {
              const inner = child(ctx);
              if (entry.binding) bind(inner, entry.binding, subject);
              arm(entry.body, inner);
              if (!split) inner.nodes.push(f.createBreakStatement());
              return f.createCaseClause(f.createStringLiteral(entry.tag), [tsBlock(inner.nodes)]);
            });
            ctx.nodes.push(
              f.createSwitchStatement(
                member(subject, s.discriminant ?? 'kind'),
                f.createCaseBlock(cases)
              )
            );
            if (split) finish(ctx, join);
          }
        }
        return false;
      },
      ...(task
        ? {
            task: {
              plan: task.plan,
              join: (_next, ctx, _outer, body) => {
                const name = ctx.scope.take('cont');
                const { parameters, type } = task.joinSignature();
                const inner = child(ctx);
                rebind(inner);
                body(inner);
                ctx.nodes.push(tsVariable(name, arrow(parameters, inner.nodes, type)));
                return name;
              },
              suspend: (s, _next, ctx, _join, body) => {
                const { before, operation } = task.command(s, ctx.scope, ex);
                ctx.nodes.push(...before);
                const params = (task.rebind ? ['$nv', '$nt'] : [task.view, task.control]).map((n) =>
                  tsParam(n)
                );
                if (s.binding) {
                  const name = ctx.scope.take(s.binding.name);
                  bindings.bind(s.binding, name);
                  params.push(tsParam(name));
                }
                const inner = { nodes: [], scope: ctx.scope };
                rebind(inner);
                body(inner);
                ctx.nodes.push(
                  f.createReturnStatement(
                    call(member(id(task!.control), 'await'), [
                      operation,
                      arrow(params, inner.nodes),
                    ])
                  )
                );
              },
              finish: (ctx, join) => {
                finish(ctx, join);
              },
            },
          }
        : {}),
    }
  );
  return { nodes, terminal };
}
