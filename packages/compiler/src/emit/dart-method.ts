/**
 * Parameter binding, pending-field staging, local helper emission, and
 * behavior method lowering for native Dart lowering.
 */
import {
  trivialPureValue,
  type Behavior,
  type ComponentBody,
  type Stmt as IrStmt,
  type ValueType,
} from '../ir.ts';
import type { BehaviorFacts, BodyAnalysis } from '../middle.ts';
import type { NameAllocator } from './names.ts';
import type { Expr, Member, Param, Stmt, Type } from './dart-ast.ts';
import type { DartData } from './dart-data.ts';
import { dynamicBranches } from './dynamic-branches.ts';
import {
  call,
  emptyEnv,
  forkEnv,
  member,
  name,
  snapshotListExpr,
  type DartEnv,
  type DartHost,
} from './dart-values.ts';

export interface DartMethodContext {
  readonly body: ComponentBody;
  readonly info: BodyAnalysis;
  readonly host: DartHost;
  readonly data: DartData;
  readonly byId: ReadonlyMap<string, Behavior>;
  readonly liveFields: ReadonlySet<string>;
  readonly memberName: ReadonlyMap<string, string>;
  readonly localTypes: Map<string, ValueType>;
  readonly queue?: { name: string; type: Type; init: Expr };
  type(t: ValueType, generic?: boolean): Type;
  methodName(id: string): string;
  locals(): NameAllocator;
  flow(stmts: readonly IrStmt[], env: DartEnv, fn: Behavior): boolean;
}

export function bindParams(ctx: DartMethodContext, fn: Behavior, env: DartEnv): Param[] {
  return fn.params.map((p) => {
    const local = env.names.take(p.name);
    env.locals.set(p.id, name(local));
    ctx.localTypes.set(p.id, p.type);
    return { name: local, type: ctx.type(p.type) };
  });
}

/** Local functions for pure helpers that read staged fields in `env.staged`. */
export function emitPendingHelpers(
  ctx: DartMethodContext,
  facts: BehaviorFacts,
  env: DartEnv
): void {
  const seen = new Set<string>();
  const visit = (id: string) => {
    const fn = ctx.byId.get(id);
    const callee = ctx.info.behaviors.get(id);
    if (
      seen.has(id) ||
      fn?.phase !== 'pure' ||
      !callee ||
      trivialPureValue(fn) ||
      ![...callee.reads].some((r) => env.staged.has(r))
    )
      return;
    seen.add(id);
    callee.calls.forEach(visit);
    const inner = forkEnv(env, []);
    delete inner.action;
    delete inner.queued;
    delete inner.task;
    const params = bindParams(ctx, fn, inner);
    ctx.flow(fn.body, inner, fn);
    const local = env.names.take(
      ctx.host.transactional ? `read_${fn.binding.name}` : fn.binding.name
    );
    env.out.push({
      kind: 'function',
      ret: ctx.type(fn.binding.type),
      name: local,
      params,
      body: inner.out,
    });
    env.helpers.set(id, local);
  };
  facts.calls.forEach(visit);
}

/** Pending locals of a staged entry or task segment, then local functions for helpers reading them. */
export function stageFields(
  ctx: DartMethodContext,
  facts: BehaviorFacts,
  env: DartEnv,
  statements?: readonly IrStmt[]
): void {
  const staged = new Map<string, string>();
  const discarded = new Set<string>();
  if (facts.execution.stageWrites) {
    const fields = facts.task
      ? (facts.task.segmentFields.get(statements?.[0]!) ?? [])
      : facts.writes;
    for (const id of fields) {
      if (!ctx.liveFields.has(id) || (!facts.reads.has(id) && !facts.publishedFields.has(id))) {
        discarded.add(id);
        continue;
      }
      const field = ctx.body.fields.find((f) => f.binding.id === id)!;
      const local = env.names.take(
        ctx.host.transactional || facts.task ? `pending_${field.binding.name}` : field.binding.name
      );
      staged.set(id, local);
      env.out.push({ kind: 'var', name: local, init: name(ctx.memberName.get(id)!) });
    }
  }
  env.staged = staged;
  env.discarded = discarded;
  env.knownBools = new Map();
  emitPendingHelpers(ctx, facts, env);
}

export function snapshotParams(
  ctx: DartMethodContext,
  fn: Behavior,
  env: DartEnv,
  out: Stmt[] = env.out
): void {
  for (const p of fn.params) {
    const branches = dynamicBranches((t) => ctx.data.data(t), p.type);
    if (branches) {
      out.push({
        kind: 'expr',
        expr: call(member(env.locals.get(p.id)!, 'checkDomain'), [
          {
            kind: 'list',
            items: branches.map(({ leaf, depth }) => ({
              kind: 'record',
              items: [
                { kind: 'string', value: leaf },
                { kind: 'int', value: depth },
              ],
            })),
          },
        ]),
      });
      continue;
    }
    if (!ctx.data.listKind(p.type)) continue;
    const current = (env.locals.get(p.id)! as Extract<Expr, { kind: 'name' }>).name;
    const snapshot = env.names.take(`${current}Snapshot`);
    out.push({
      kind: 'final',
      name: snapshot,
      init: snapshotListExpr(ctx.data, name(current), p.type),
    });
    env.locals.set(p.id, name(snapshot));
  }
}

export function lowerDartMethod(
  ctx: DartMethodContext,
  fn: Behavior,
  mode: 'pure' | 'action' | 'task',
  synchronous = false
): Member {
  const env = emptyEnv(ctx.locals());
  const params = bindParams(ctx, fn, env);
  const facts = ctx.info.behaviors.get(fn.binding.id)!;
  let ret = ctx.type(fn.binding.type);
  if (mode === 'task') {
    snapshotParams(ctx, fn, env);
    const invocation = env.names.take('task');
    const taskOut: Stmt[] = [];
    const taskEnv = forkEnv(env, taskOut, {
      task: { invocation, facts, plan: facts.task! },
    });
    stageFields(ctx, facts, taskEnv, fn.body);
    ctx.flow(fn.body, taskEnv, fn);
    const group = ctx.host.taskGroup!(fn.binding.id);
    const startExpr = call(member(name(group), 'start'), [
      { kind: 'closure', params: [{ name: invocation }], body: taskOut },
    ]);
    env.out.push({ kind: 'return', value: startExpr });
    return {
      kind: 'method',
      ret: { name: ctx.host.support('ProtoTaskInvocation'), args: [ret] },
      name: ctx.methodName(fn.binding.id),
      params,
      body: env.out,
    };
  }
  const preamble: Stmt[] = [];
  if (mode === 'action') {
    snapshotParams(ctx, fn, env, ctx.queue ? preamble : env.out);
    env.action = ret;
    env.queued = !!ctx.queue;
    if (!ctx.queue) ret = ctx.host.completedType(ret);
  }
  if (facts.execution.stageWrites) stageFields(ctx, facts, env);
  if (!ctx.flow(fn.body, env, fn) && mode === 'action' && !ctx.queue)
    env.out.push({ kind: 'return', value: ctx.host.completed(env.action!, { kind: 'null' }) });
  if (mode !== 'action' || !ctx.queue)
    return { kind: 'method', ret, name: ctx.methodName(fn.binding.id), params, body: env.out };
  // A serialized entry runs now, or after the publication in progress when it re-enters.
  const run: Expr = {
    kind: 'call',
    fn: member(
      name(ctx.queue.name),
      synchronous
        ? 'runSynchronous'
        : ctx.info.partActions.has(fn.binding.id)
          ? 'runWithParts'
          : 'run'
    ),
    types: [ret],
    args: [{ kind: 'closure', body: env.out }],
  };
  return {
    kind: 'method',
    ret: ctx.host.completedType(ret),
    name: ctx.methodName(fn.binding.id),
    params,
    body: [...preamble, { kind: 'return', value: run }],
  };
}
