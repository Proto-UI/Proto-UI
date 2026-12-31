/** TypeScript statement construction over the single checked structural traversal.
 * No CodeWriter, framework names or whole-source parsing in the language backend. */
import ts from 'typescript';
import type { Binding, ChangeObserver, CommitEffect, Expr, Stmt, ValueType } from '../ir.ts';
import type { TaskPlan } from '../middle.ts';
import { reject } from '../targets/validate.ts';
import type { NameAllocator } from './names.ts';
import { emitFlow, type FlowAwait, type FlowLeaf } from './flow.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  plainNode,
  readsName,
  withOrigin,
  withOriginAll,
} from './typescript-ast.ts';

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
/** Parameters under the names that a finished body reads. An unread one keeps its place with a
 * leading underscore, and a callback leaves out the unread ones at its end. */
export const tsReadParams = (
  parameters: readonly ts.ParameterDeclaration[],
  body: ts.Node,
  callback = true
): ts.ParameterDeclaration[] => {
  const read = parameters.map(({ name }) => readsName((name as ts.Identifier).text, body));
  const end = callback ? read.lastIndexOf(true) + 1 : parameters.length;
  return parameters
    .slice(0, end)
    .map((item, index) =>
      read[index] ? item : tsParam(`_${(item.name as ts.Identifier).text}`, item.type)
    );
};
const statement = f.createExpressionStatement;
const assign = (left: ts.Expression, right: ts.Expression) =>
  statement(f.createAssignment(left, right));
const arrow = (
  parameters: readonly ts.ParameterDeclaration[],
  body: readonly ts.Statement[],
  type?: ts.TypeNode
) => f.createArrowFunction(undefined, undefined, parameters, type, undefined, tsBlock(body));

/** Delivery binding for the current owner. Prepared operands belong to the
 * checked segment, including across conditional suspension and joins. */
export interface TsDelivery {
  partView(): ts.Expression;
  methodView?: ts.Expression;
  owner: ts.Expression;
  support(name: string): ts.Expression;
  input?: ts.ParameterDeclaration;
  signal(target: string, value: () => ts.Expression): ts.Expression;
  task(
    kind: 'start' | 'cancel',
    target: string,
    args: readonly ts.Expression[],
    scope: NameAllocator
  ): ts.Expression;
  request?(
    sourceView: ts.Expression,
    lease: ts.Expression,
    name: string,
    args: readonly ts.Expression[],
    callback: string
  ): ts.Expression;
  capability?(
    cap: string,
    op: string | undefined,
    args: readonly ts.Expression[],
    scope: NameAllocator
  ): ts.Expression;
}

export function tsTaskCall(
  group: ts.Expression,
  scope: NameAllocator,
  start?: { run: ts.Expression; args: readonly ts.Expression[]; observe: ts.Expression }
): ts.Expression {
  const issue = scope.take('$afterCommit');
  const args: ts.Expression[] = [
    f.createArrowFunction(
      undefined,
      undefined,
      [tsParam(issue)],
      undefined,
      undefined,
      call(id(issue))
    ),
  ];
  if (start) {
    const view = scope.take('$view'),
      control = scope.take('$task');
    args.push(
      f.createArrowFunction(
        undefined,
        undefined,
        [tsParam(view), tsParam(control)],
        undefined,
        undefined,
        call(start.run, [id(view), id(control), ...start.args])
      ),
      start.observe
    );
  }
  return call(member(group, start ? 'start' : 'cancel'), args);
}

/** Capture each watched value once. Compute every change flag before queuing
 * callbacks in declaration order, including observers sharing a watched value. */
export function lowerObserverDiff(
  observers: readonly ChangeObserver[],
  capture: (key: string, index: number) => () => ts.Identifier
) {
  const keys = [...new Set(observers.flatMap((observer) => observer.watched))];
  const comparisons = keys.map(capture);
  return (reserve: (fn: string, changed: ts.Expression, observer: ChangeObserver) => void) => {
    const flags = new Map(keys.map((key, i) => [key, comparisons[i]!()] as const));
    for (const observer of observers) {
      const { fn, watched } = observer;
      const conditions = watched.map((key): ts.Expression => flags.get(key)!);
      reserve(
        fn,
        conditions.reduce((left, right) => f.createLogicalOr(left, right)),
        observer
      );
    }
  };
}

export interface TsCommit {
  delivery: TsDelivery;
  publish?(fields: readonly string[], scope: NameAllocator): readonly ts.Statement[];
  result: 'value' | 'unit' | 'void' | 'deferred' | { outcome: ts.Expression | undefined };
}

/** Every successful action returns after its commit. Only a task can
 * resume and reach another publication with the same guarded slot. */
function lowerTsDelivery(
  effects: readonly CommitEffect[],
  binding: TsDelivery,
  scope: NameAllocator,
  locals: Map<string, string>,
  ex: (value: Expr) => ts.Expression,
  resumable: boolean,
  sourceView: ts.Expression | undefined
): ts.Expression {
  const operation = (effect: CommitEffect): ts.Expression => {
    if (effect.kind === 'emit') return binding.signal(effect.target, () => ex(effect.value));
    if (effect.effect !== 'cap')
      return binding.task(effect.effect, effect.fn, effect.args.map(ex), scope);
    if (effect.cap === 'positioning') {
      if (!sourceView || !binding.capability)
        reject('host-lowering', effect.source, 'Missing target alignment owner.');
      return f.createLogicalAnd(
        f.createStrictEquality(sourceView, binding.partView()),
        binding.capability(effect.cap, effect.op, effect.args.map(ex), scope)
      );
    }
    if (effect.cap === 'anatomy') {
      const [receiver, name, ...args] = effect.args;
      const part = call(ex(receiver!));
      if (!sourceView) reject('ir-shape', effect.source, 'Missing anatomy owner view.');
      const deliver = (op: ts.Expression) =>
        f.createLogicalAnd(f.createStrictEquality(sourceView, binding.partView()), op);
      if (!name) return deliver(call(member(part, 'focusSelf')));
      if (name.kind !== 'lit' || name.value.kind !== 'text')
        reject('host-lowering', effect.source, 'Expected static anatomy operation metadata.');
      if (effect.op === 'request') {
        if (!binding.request)
          reject('host-lowering', effect.source, 'Part requests require an action scope.');
        return deliver(
          binding.request(sourceView, ex(receiver!), name.value.value, args.map(ex), effect.fn)
        );
      }
      return deliver(
        effect.op === 'focusSelf'
          ? call(member(part, 'focusSelf'), [plainNode(JSON.parse(name.value.value))])
          : call(member(part, name.value.value), args.map(ex))
      );
    }
    if (effect.cap === 'focus' && effect.op === 'focusSelf') {
      if (!binding.capability)
        reject('host-lowering', effect.source, `Cannot deliver ${effect.cap}.${effect.op}.`);
      const [raw] = effect.args;
      if (!raw) return binding.capability('focus', 'focusSelf', [], scope);
      if (raw.kind !== 'lit' || raw.value.kind !== 'text')
        reject('host-lowering', effect.source, 'Expected static focusSelf options metadata.');
      return binding.capability(
        'focus',
        'focusSelf',
        [plainNode(JSON.parse(raw.value.value))],
        scope
      );
    }
    if (!binding.capability)
      reject('host-lowering', effect.source, `Cannot deliver ${effect.cap}.${effect.op}.`);
    return binding.capability(effect.cap!, effect.op, effect.args.map(ex), scope);
  };
  const callbacks = effects.map((effect) => {
    const params = effect.kind === 'emit' && binding.input ? [binding.input] : [];
    const guard = effect.guard;
    if (guard === undefined)
      return arrow(params, [withOrigin(statement(operation(effect)), effect.source)]);
    const slot = locals.get(guard);
    if (!slot) reject('ir-shape', effect.source, 'Committed effect has no local slot.');
    const capture =
      resumable &&
      (effect.kind === 'emit'
        ? effect.value.kind === 'prepared'
        : effect.args.some((arg) => arg.kind === 'prepared'));
    const body: ts.Statement[] = [];
    if (capture) {
      const prepared = scope.take('prepared');
      body.push(tsVariable(prepared, f.createNonNullExpression(id(slot))));
      locals.set(guard, prepared);
    }
    try {
      if (resumable) body.push(assign(id(slot), id('undefined')));
      body.push(withOrigin(statement(operation(effect)), effect.source));
    } finally {
      if (capture) locals.set(guard, slot);
    }
    return f.createConditionalExpression(
      f.createStrictEquality(id(slot), id('undefined')),
      undefined,
      id('undefined'),
      undefined,
      arrow(params, body)
    );
  });
  if (binding.methodView)
    return call(binding.support('sendMethodSignals'), [
      binding.owner,
      arrow([], [f.createReturnStatement(binding.methodView)]),
      ...callbacks,
    ]);
  return call(binding.support('sendSignals'), [binding.owner, ...callbacks]);
}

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
  readonly locals: Map<string, string>;
  readonly commit?: TsCommit;
  readonly leaf: (statement: FlowLeaf, scope: NameAllocator) => readonly ts.Statement[];
  readonly labelHint?: (label: string) => string;
  readonly task?: TsTaskNodes;
}

export function lowerTsStatements(
  list: readonly Stmt[],
  scope: NameAllocator,
  bindings: TsFlowBindings
): { nodes: ts.Statement[]; terminal: boolean } {
  type Context = { nodes: ts.Statement[]; scope: NameAllocator; outcome?: ts.Expression };
  const nodes: ts.Statement[] = [],
    labels = new Map<string, string>();
  const ex = bindings.expression,
    task = bindings.task;
  const child = (ctx: Context): Context => ({ nodes: [], scope: ctx.scope.scope() });
  const bind = (ctx: Context, binding: Binding, value: ts.Expression, type?: ts.TypeNode) => {
    const name = ctx.scope.take(binding.name);
    bindings.bind(binding, name);
    ctx.nodes.push(withOrigin(tsVariable(name, value, type), binding.source, binding.name));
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
            withOrigin(
              tsVariable(
                name,
                undefined,
                f.createUnionTypeNode([
                  f.createTupleTypeNode(s.operands.map(bindings.typeOf)),
                  f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
                ]),
                true
              ),
              s.source,
              s.name
            )
          );
        } else if (s.kind === 'prepare') {
          ctx.nodes.push(
            withOrigin(
              assign(
                id(bindings.locals.get(s.slot)!),
                f.createArrayLiteralExpression(s.values.map(ex))
              ),
              s.source
            )
          );
        } else if (s.kind === 'commit' && bindings.commit) {
          const { delivery, publish, result } = bindings.commit;
          const view = task && id(task.view);
          if (task) {
            const index = task.plan.publicationIndex.get(s);
            if (index === undefined)
              reject('ir-shape', s.source, 'Task commit has no middle-end publication plan.');
            if (result === 'deferred' && task.plan.publications.length > 1)
              ctx.nodes.push(
                withOrigin(
                  assign(member(view!, '$publication'), f.createNumericLiteral(index)),
                  s.source
                )
              );
          }
          const sourceView = s.effects.some(
            (e) => e.kind === 'call' && (e.cap === 'anatomy' || e.cap === 'positioning')
          )
            ? id(ctx.scope.take('sourceView'))
            : undefined;
          if (sourceView) ctx.nodes.push(tsVariable(sourceView.text, delivery.partView()));
          if (publish && s.fields.length)
            ctx.nodes.push(...withOriginAll(publish(s.fields, ctx.scope), s.source));
          const outcome = s.effects.length
            ? lowerTsDelivery(
                s.effects,
                delivery,
                ctx.scope,
                bindings.locals,
                ex,
                !!task,
                sourceView
              )
            : undefined;
          if (result === 'deferred') {
            if (outcome)
              ctx.nodes.push(
                withOrigin(
                  assign(
                    member(view!, '$deliver'),
                    f.createArrowFunction(undefined, undefined, [], undefined, undefined, outcome)
                  ),
                  s.source
                )
              );
          } else if (typeof result === 'object') {
            if (outcome) ctx.nodes.push(withOrigin(assign(result.outcome!, outcome), s.source));
          } else ctx.outcome = outcome;
        } else if (s.kind === 'return') {
          if (task)
            ctx.nodes.push(
              withOrigin(
                f.createReturnStatement(
                  call(member(id(task!.control), 'complete'), [
                    s.value ? ex(s.value) : id('undefined'),
                  ])
                ),
                s.source
              )
            );
          else if (bindings.commit) {
            // resolveSegments puts a commit immediately before every successful action return.
            const { result, delivery } = bindings.commit;
            const outcome =
              ctx.outcome ?? (result === 'void' ? undefined : delivery.support('committed'));
            ctx.nodes.push(
              withOrigin(
                f.createReturnStatement(
                  result === 'value'
                    ? call(delivery.support('actionValue'), [outcome!, ex(s.value!)])
                    : outcome
                ),
                s.source
              )
            );
          } else
            ctx.nodes.push(
              withOrigin(f.createReturnStatement(s.value ? ex(s.value) : undefined), s.source)
            );
        } else if (s.kind === 'exit') {
          const label = labels.get(s.label);
          if (!label) reject('ir-shape', s.source, 'Helper exit has no local label.');
          ctx.nodes.push(withOrigin(f.createBreakStatement(id(label)), s.source));
        } else {
          const emitted = bindings.leaf(s, ctx.scope);
          ctx.nodes.push(...withOriginAll(emitted, s.source));
        }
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
        ctx.nodes.push(
          withOrigin(f.createLabeledStatement(id(label), tsBlock(inner.nodes)), s.source)
        );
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
            withOrigin(
              f.createIfStatement(
                test,
                tsBlock(left.nodes),
                s.else.length || split ? tsBlock(right.nodes) : undefined
              ),
              s.source
            )
          );
        } else {
          const name = s.value.kind === 'ref' ? undefined : ctx.scope.take('matched');
          const subject = name ? id(name) : ex(s.value);
          if (name) ctx.nodes.push(withOrigin(tsVariable(name, ex(s.value)), s.source));
          if (s.mode === 'presence') {
            const present = s.cases.find((c) => c.tag === 'present'),
              omitted = s.cases.find((c) => c.tag === 'omitted');
            const left = child(ctx),
              right = child(ctx);
            if (present?.binding) bind(left, present.binding, member(subject, 'value'));
            arm(present?.body ?? [], left);
            if (omitted?.body.length || split) arm(omitted?.body ?? [], right);
            ctx.nodes.push(
              withOrigin(
                f.createIfStatement(
                  f.createBinaryExpression(
                    member(subject, 'kind'),
                    ts.SyntaxKind.EqualsEqualsEqualsToken,
                    f.createStringLiteral('present')
                  ),
                  tsBlock(left.nodes),
                  omitted?.body.length || split ? tsBlock(right.nodes) : undefined
                ),
                s.source
              )
            );
          } else {
            const cases = s.cases.map((entry) => {
              const inner = child(ctx);
              if (entry.binding) bind(inner, entry.binding, subject);
              if (!arm(entry.body, inner)) inner.nodes.push(f.createBreakStatement());
              return f.createCaseClause(f.createStringLiteral(entry.tag), [tsBlock(inner.nodes)]);
            });
            ctx.nodes.push(
              withOrigin(
                f.createSwitchStatement(
                  member(subject, s.discriminant ?? 'kind'),
                  f.createCaseBlock(cases)
                ),
                s.source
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
                const used = tsReadParams(parameters, tsBlock(inner.nodes), false);
                ctx.nodes.push(tsVariable(name, arrow(used, inner.nodes, type)));
                return name;
              },
              suspend: (s, _next, ctx, _join, body) => {
                const { before, operation } = task.command(s, ctx.scope, ex);
                ctx.nodes.push(...withOriginAll(before, s.source, s.binding?.name));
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
                  withOrigin(
                    f.createReturnStatement(
                      call(member(id(task!.control), 'await'), [
                        operation,
                        arrow(tsReadParams(params, tsBlock(inner.nodes)), inner.nodes),
                      ])
                    ),
                    s.source,
                    s.binding?.name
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
