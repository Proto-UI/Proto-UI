/**
 * Statement, branch, tagged-union match, and task-continuation lowering
 * handlers supplied to the shared `emitFlow` driver for native Dart.
 */
import type { DataType, Expr as IrExpr, Stmt as IrStmt } from '../ir.ts';
import { writes } from '../semantic/local-writes.ts';
import type { BehaviorFacts } from '../middle.ts';
import type { Expr, Param, Stmt } from './dart-ast.ts';
import type { FlowOperations } from './flow.ts';
import {
  bin,
  call,
  dartNumberInvalid,
  dartNumberListInvalid,
  forkEnv,
  isNull,
  member,
  name,
  snapshotListExpr,
  type DartEnv,
  type TaskJoin,
} from './dart-values.ts';
import { lowerAwaitOperation, type DartCapsContext } from './dart-caps.ts';
import { emitPendingHelpers, stageFields, type DartMethodContext } from './dart-method.ts';

export interface DartFlowContext extends DartMethodContext {
  readonly capsContext: DartCapsContext;
  dataOf: DartCapsContext['dataOf'];
  expr(e: IrExpr, env: DartEnv | undefined): Expr;
  typeOf: DartCapsContext['typeOf'];
  constBool: DartCapsContext['constBool'];
  narrow(test: IrExpr, truthy: boolean, env: DartEnv): DartEnv;
  pureExpr(e: IrExpr, env: DartEnv): boolean;
  invoke(id: string, args: Expr[], env: DartEnv | undefined): Expr;
  emitCommit(s: Extract<IrStmt, { kind: 'commit' }>, env: DartEnv): void;
}

export function lowerLeafStmt(
  ctx: DartFlowContext,
  s: IrStmt,
  env: DartEnv,
  usedLocals: ReadonlySet<string>
): void {
  if (s.kind === 'let') {
    const value = ctx.expr(s.value, env);
    if (!usedLocals.has(s.binding.id)) {
      if (!ctx.pureExpr(s.value, env)) env.out.push({ kind: 'expr', expr: value });
      return;
    }
    const known = ctx.constBool(s.value, env);
    if (known !== undefined) {
      env.locals.set(s.binding.id, { kind: 'bool', value: known });
      ctx.localTypes.set(s.binding.id, s.binding.type);
      return;
    }
    const local = env.names.take(s.binding.name);
    env.locals.set(s.binding.id, name(local));
    ctx.localTypes.set(s.binding.id, s.binding.type);
    env.out.push({
      kind: 'final',
      ...(s.value.kind === 'tagged' ? { type: ctx.type(s.binding.type) } : {}),
      name: local,
      init: value,
    });
  } else if (s.kind === 'exit') {
    env.out.push({ kind: 'break', label: env.labels.get(s.label)! });
  } else if (s.kind === 'set') {
    const value = ctx.expr(s.value, env);
    const field = ctx.body.fields.find((f) => f.binding.id === s.target);
    if (field?.constraints) {
      const tmp = env.names.take('checkedVal');
      const isList = ctx.dataOf(field.binding.type)?.kind === 'number-list';
      env.out.push(
        { kind: 'final', name: tmp, init: value },
        {
          kind: 'if',
          cond: isList
            ? dartNumberListInvalid(ctx.host, name(tmp), field.constraints)
            : dartNumberInvalid(ctx.host, name(tmp), field.constraints),
          then: [
            {
              kind: 'expr',
              expr: { kind: 'throw', expr: ctx.host.failure('constraint-violation') },
            },
          ],
        }
      );
      if (!env.discarded.has(s.target) && ctx.liveFields.has(s.target)) {
        const target = env.staged.get(s.target) ?? ctx.memberName.get(s.target)!;
        env.out.push({ kind: 'expr', expr: bin('=', name(target), name(tmp)) });
      }
      return;
    }
    if (env.discarded.has(s.target) || !ctx.liveFields.has(s.target)) {
      if (!ctx.pureExpr(s.value, env)) env.out.push({ kind: 'expr', expr: value });
      return;
    }
    const target = env.staged.get(s.target) ?? ctx.memberName.get(s.target)!;
    env.out.push({ kind: 'expr', expr: bin('=', name(target), value) });
    if (env.staged.has(s.target)) {
      const known = ctx.constBool(s.value, env);
      if (known !== undefined) env.knownBools.set(s.target, known);
      else env.knownBools.delete(s.target);
    }
  } else if (s.kind === 'effect-slot') {
    if (!usedLocals.has(s.id)) {
      env.slots.set(s.id, { operands: s.operands });
      return;
    }
    const local = env.names.take(s.name);
    env.slots.set(s.id, { name: local, operands: s.operands });
    env.out.push({
      kind: 'var',
      name: local,
      type: { name: '', fields: s.operands.map((t) => ctx.type(t)), nullable: true },
    });
  } else if (s.kind === 'prepare') {
    const slot = env.slots.get(s.slot);
    if (!slot) throw new Error('a prepared effect reached Dart lowering without its slot');
    const values = s.values.map((v) => ctx.expr(v, env));
    if (slot.name)
      env.out.push({
        kind: 'expr',
        expr: bin('=', name(slot.name), { kind: 'record', items: values }),
      });
    else
      s.values.forEach((v, i) => {
        if (!ctx.pureExpr(v, env)) env.out.push({ kind: 'expr', expr: values[i]! });
      });
  } else if (s.kind === 'call' && (!s.effect || s.effect === 'invoke')) {
    const callee = ctx.byId.get(s.fn)!;
    if (callee.phase !== 'pure' && callee.phase !== 'init')
      throw new Error('an action invocation reached Dart lowering unresolved');
    env.out.push({
      kind: 'expr',
      expr: ctx.invoke(
        s.fn,
        s.args.map((a) => ctx.expr(a, env)),
        env
      ),
    });
  } else if (s.kind === 'commit') {
    ctx.emitCommit(s, env);
  } else if (s.kind === 'fail') {
    env.out.push({ kind: 'expr', expr: { kind: 'throw', expr: ctx.host.failure(s.reason) } });
  } else if (s.kind === 'return') {
    const value = s.value ? ctx.expr(s.value, env) : undefined;
    if (env.task) {
      env.out.push(
        {
          kind: 'expr',
          expr: call(member(name(env.task.invocation), 'complete'), value ? [value] : []),
        },
        { kind: 'return' }
      );
    } else {
      env.out.push({
        kind: 'return',
        value:
          env.action && !env.queued
            ? ctx.host.completed(env.action, value ?? { kind: 'null' })
            : value,
      });
    }
  } else {
    throw new Error(`${s.kind} statements are not admitted to Dart lowering`);
  }
}

/** Whether printed statements leave the labelled block. */
const breaksTo = (label: string, node: unknown): boolean => {
  if (!node || typeof node !== 'object') return false;
  if ('kind' in node && node.kind === 'break' && 'label' in node && node.label === label)
    return true;
  return Object.values(node).some((child) => breaksTo(label, child));
};

/** What a nested statement may have changed is no longer known after it. */
function forgetWritten(stmts: readonly IrStmt[], env: DartEnv): void {
  const written = writes(stmts);
  if (written === 'everything') env.knownBools.clear();
  else for (const target of written) env.knownBools.delete(target);
}

export function lowerScopeStmt(
  s: Extract<IrStmt, { kind: 'scope' }>,
  env: DartEnv,
  facts: BehaviorFacts,
  inner: (stmts: readonly IrStmt[], env: DartEnv) => boolean
): boolean {
  if (!facts.exitedScopes.has(s.label)) return inner(s.body, env);
  const label = env.names.take('scope');
  const out: Stmt[] = [];
  const scope = forkEnv(env, out, { labels: new Map(env.labels).set(s.label, label) });
  const done = inner(s.body, scope);
  if (!breaksTo(label, out)) {
    // The exits stood in arms that a known value left out.
    env.out.push(...out);
    env.knownBools.clear();
    for (const [id, value] of scope.knownBools) env.knownBools.set(id, value);
    return done;
  }
  forgetWritten(s.body, env);
  env.out.push({ kind: 'block', label, body: out });
  return false;
}

/** A union match: one switch case per subclass, which Dart promotes a local subject to. */
export function lowerUnionMatch(
  ctx: DartFlowContext,
  s: Extract<IrStmt, { kind: 'match' }>,
  env: DartEnv,
  arm: (stmts: readonly IrStmt[], env: DartEnv) => boolean,
  usedLocals: ReadonlySet<string>
): boolean {
  const t = ctx.typeOf(s.value, env)!;
  const dt = ctx.dataOf(t) as Extract<DataType, { kind: 'tagged' }>;
  let subject = ctx.expr(s.value, env);
  if (s.value.kind !== 'ref') {
    const local = env.names.take('matched');
    env.out.push({
      kind: 'final',
      ...(s.value.kind === 'tagged' ? { type: ctx.type(t) } : {}),
      name: local,
      init: subject,
    });
    subject = name(local);
  }
  let done = true;
  const cases = dt.cases.map((c) => {
    const selected = s.cases.find((x) => x.tag === c.tag);
    const inner = forkEnv(env, []);
    if (s.value.kind === 'ref') inner.cases.set(s.value.id, c.tag);
    const b = selected?.binding;
    if (b && usedLocals.has(b.id)) {
      const local = env.names.take(b.name);
      inner.locals.set(b.id, name(local));
      ctx.localTypes.set(b.id, b.type);
      // Bound to the promoted subject, the local has the case's type.
      if (b.type !== c.payload) inner.cases.set(b.id, c.tag);
      inner.out.push({
        kind: 'final',
        name: local,
        init: b.type === c.payload ? member(subject, ctx.data.payload(t)) : subject,
      });
    }
    const ends = arm(selected?.body ?? [], inner);
    if (!ends) done = false;
    return { type: ctx.data.variant(t, c.tag), body: inner.out };
  });
  forgetWritten([s], env);
  env.out.push({ kind: 'switch', subject, cases });
  return done;
}

export function lowerBranchStmt(
  ctx: DartFlowContext,
  s: Extract<IrStmt, { kind: 'if' | 'match' }>,
  env: DartEnv,
  arm: (stmts: readonly IrStmt[], env: DartEnv) => boolean,
  usedLocals: ReadonlySet<string>
): boolean {
  const sub = (stmts: readonly IrStmt[], next: DartEnv) => {
    const out: Stmt[] = [];
    const done = arm(stmts, forkEnv(next, out));
    return [out, done] as const;
  };
  if (s.kind === 'if') {
    const known = ctx.constBool(s.test, env);
    if (known !== undefined) return arm(known ? s.then : s.else, env);
    const cond = ctx.expr(s.test, env);
    const [then, left] = sub(s.then, ctx.narrow(s.test, true, env));
    const [other, right] = sub(s.else, ctx.narrow(s.test, false, env));
    // An arm that leaves tells nothing about what follows.
    if (!left) forgetWritten(s.then, env);
    if (!right) forgetWritten(s.else, env);
    env.out.push({
      kind: 'if',
      cond,
      then,
      ...(other.length ? { else: other } : {}),
    });
    // What follows an arm that ends knows what the other one knew.
    if (left !== right)
      for (const id of ctx.narrow(s.test, !left, env).promoted) env.promoted.add(id);
    return left && right;
  }
  if (s.mode !== 'presence') return lowerUnionMatch(ctx, s, env, arm, usedLocals);
  // Presence match: `if (v case final x?)` binds the present value.
  const present = s.cases.find((c) => c.tag === 'present');
  const absent = s.cases.find((c) => c.tag === 'omitted');
  const subject = ctx.expr(s.value, env);
  const bound = present?.binding && usedLocals.has(present.binding.id);
  const inner = forkEnv(env, []);
  let bind: string | undefined;
  if (bound) {
    bind = env.names.take(present.binding!.name);
    const held = name(bind);
    const boxed = ctx.data.boxes(ctx.typeOf(s.value, env));
    inner.locals.set(present.binding!.id, boxed ? ctx.data.unboxed(held) : held);
    ctx.localTypes.set(present.binding!.id, present.binding!.type);
  }
  if (s.value.kind === 'ref') inner.promoted.add(s.value.id);
  const [some, left] = sub(present?.body ?? [], inner);
  const [none, right] = sub(absent?.body ?? [], env);
  forgetWritten([s], env);
  // What follows an arm that ends knows that the value is there.
  if (right && !left && s.value.kind === 'ref') env.promoted.add(s.value.id);
  env.out.push(
    !bind && !some.length && none.length
      ? { kind: 'if', cond: isNull(subject, false), then: none }
      : {
          kind: 'if',
          cond: bind ? subject : isNull(subject, true),
          bind,
          then: some,
          ...(none.length ? { else: none } : {}),
        }
  );
  return left && right;
}

export function createTaskFlowHandlers(
  ctx: DartFlowContext,
  env: DartEnv,
  usedLocals: ReadonlySet<string>
): NonNullable<FlowOperations<DartEnv, TaskJoin>['task']> {
  return {
    plan: env.task!.plan,
    join: (_continuation, joinCtx, _outer, emitBody) => {
      const joinName = joinCtx.names.take('continueTask');
      const fields = [...joinCtx.staged.keys()];
      const joinNames = joinCtx.names.scope();
      const joinStaged = new Map<string, string>();
      const params: Param[] = fields.map((id) => {
        const field = ctx.body.fields.find((entry) => entry.binding.id === id)!;
        const paramName = joinNames.take(`pending_${field.binding.name}`);
        joinStaged.set(id, paramName);
        return { name: paramName, type: ctx.type(field.binding.type) };
      });
      const joinOut: Stmt[] = [];
      const joinEnv = forkEnv(joinCtx, joinOut, {
        names: joinNames,
        staged: joinStaged,
        knownBools: new Map(),
      });
      emitPendingHelpers(ctx, joinCtx.task!.facts, joinEnv);
      emitBody(joinEnv);
      joinCtx.out.push({
        kind: 'function',
        ret: { name: 'void' },
        name: joinName,
        params,
        body: joinOut,
      });
      return { name: joinName, fields };
    },
    finish: (finishCtx, join) => {
      if (join) {
        finishCtx.out.push({
          kind: 'expr',
          expr: call(
            name(join.name),
            join.fields.map((id) => name(finishCtx.staged.get(id) ?? ctx.memberName.get(id)!))
          ),
        });
      } else {
        finishCtx.out.push({
          kind: 'expr',
          expr: call(member(name(finishCtx.task!.invocation), 'complete')),
        });
      }
      finishCtx.out.push({ kind: 'return' });
    },
    suspend: (s, continuation, suspendCtx, _join, resume) => {
      const operation = lowerAwaitOperation(ctx.capsContext, s, suspendCtx);
      const external = ctx.capsContext.unit.ir.externs.find(
        (entry) => entry.binding.id === s.extern
      )!;
      const nextNames = suspendCtx.names.scope();
      const resumeOut: Stmt[] = [];
      const nextEnv = forkEnv(suspendCtx, resumeOut, {
        names: nextNames,
        knownBools: new Map(),
      });
      const hasBound = Boolean(
        s.binding && (usedLocals.has(s.binding.id) || ctx.data.holdsList(s.binding.type))
      );
      const valName = hasBound ? nextNames.take(s.binding!.name) : '_';
      if (s.binding && hasBound) {
        ctx.localTypes.set(s.binding.id, s.binding.type);
        if (ctx.data.holdsList(s.binding.type)) {
          const snapshot = nextNames.take(`${valName}Snapshot`);
          resumeOut.push({
            kind: 'final',
            name: snapshot,
            init: snapshotListExpr(ctx.data, name(valName), s.binding.type, ctx.host.support),
          });
          nextEnv.locals.set(s.binding.id, name(snapshot));
        } else {
          nextEnv.locals.set(s.binding.id, name(valName));
        }
      }
      stageFields(ctx, suspendCtx.task!.facts, nextEnv, continuation.body);
      resume(nextEnv);
      suspendCtx.out.push(
        {
          kind: 'expr',
          expr: call(
            member(name(suspendCtx.task!.invocation), 'wait'),
            [
              { kind: 'arrow', value: operation },
              { kind: 'closure', params: [{ name: valName }], body: resumeOut },
            ],
            [ctx.type(external.binding.type)]
          ),
        },
        { kind: 'return' }
      );
    },
  };
}
