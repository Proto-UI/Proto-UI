/**
 * Native Dart lowering of one unscoped component body: entries commit directly or through
 * staged writes; a serialized body (middle-end fact) runs every entry behind one
 * `ProtoActionDispatcher`, which delivers its committed signals. Behaviors become private
 * methods of the host's state object; storage is read in place; data types become value
 * classes (`dart-data.ts`). A host binds the lowered pieces to its framework.
 */
import {
  lookupDataType,
  trivialPureValue,
  type Behavior,
  type ComponentBody,
  type Stmt as IrStmt,
  type ValueType,
} from '../ir.ts';
import { affectedObservers, liveStorage } from '../middle/body-facts.ts';
import { pureReturnExpr } from '../middle/style-rules.ts';
import type { LoweredUnit } from '../middle.ts';
import { NameAllocator } from './names.ts';
import type { Expr, Member, Type } from './dart-ast.ts';
import type { DartData } from './dart-data.ts';
import { CLASS_RESERVED, LOCAL_RESERVED } from './dart-names.ts';
import { emitFlow } from './flow.ts';
import {
  FLUTTER_GLOBAL_EVENTS,
  supportsDartEffect,
  supportsDartModule,
  supportsDartOperation,
} from './dart-admission.ts';
import {
  bin,
  call,
  createDartData,
  dartNumberInvalid,
  dartNumberListInvalid,
  literal,
  member,
  name,
  type DartAction,
  type DartBody,
  type DartEnv,
  type DartHost,
  type TaskJoin,
} from './dart-values.ts';
import { deliverCommitEffect } from './dart-caps.ts';
import { createDartExprLowerer } from './dart-expr.ts';
import { lowerDartMethod, type DartMethodContext } from './dart-method.ts';
import {
  createTaskFlowHandlers,
  lowerBranchStmt,
  lowerLeafStmt,
  lowerScopeStmt,
  type DartFlowContext,
} from './dart-flow.ts';

export {
  FLUTTER_GLOBAL_EVENTS,
  supportsDartEffect,
  supportsDartModule,
  supportsDartOperation,
  createDartData,
  type DartBody,
  type DartHost,
};

/** `privates` are the host's own private state members, named first and exactly. */
export function lowerDartBody(
  unit: LoweredUnit,
  host: DartHost,
  reserved: string[],
  privates: readonly string[] = [],
  body: ComponentBody = unit.ir,
  sharedData?: DartData
): DartBody {
  const info = unit.bodies.get(body.id)!;
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const dataOf = (t: ValueType | undefined) => (t ? lookupDataType(unit.ir.types, t) : undefined);
  const data = sharedData ?? createDartData(unit.ir, reserved, host.support);
  const type = (t: ValueType, generic = false): Type =>
    t === 'unit' && generic ? { name: 'Null' } : data.type(t);
  let casts = false;
  const isTokens = (t: ValueType | undefined) => data.listKind(t) !== null;
  const isPresence = (t: ValueType | undefined) => !!t && dataOf(t)?.kind === 'presence';
  const sameHelper = (t: ValueType): string => data.same(t);

  const { liveFields, liveLocals } = liveStorage(body, info);
  // Private state members never collide with public Flutter API.
  const members = new NameAllocator([]);
  for (const hint of privates)
    if (members.take(hint) !== hint) throw new Error(`host member ${hint} was already named`);
  const queueName =
    (host.serialize ?? info.serialized)
      ? (host.dispatcher ?? `_${members.take('actions')}`)
      : undefined;
  const memberName = new Map<string, string>();
  // Named up front so no local can shadow a member; an inlined leaf needs no method.
  for (const c of body.consumes)
    memberName.set(c.binding.id, `_${members.take(`ctx_${c.binding.name}`)}`);
  for (const f of body.fields) memberName.set(f.binding.id, `_${members.take(f.binding.name)}`);
  // A present value alone has lost its nullable type, and a null check on it is an analyzer warning.
  const inlined = (id: string) => {
    if (!info.inlinedPureBehaviors.has(id)) return false;
    const value = pureReturnExpr(byId.get(id));
    return !(value?.kind === 'tagged' && isPresence(value.type));
  };
  for (const fn of body.behaviors)
    if (!trivialPureValue(fn) && !inlined(fn.binding.id))
      memberName.set(fn.binding.id, `_${members.take(fn.binding.name)}`);
  const methodName = (id: string) => memberName.get(id)!;
  const readContexts = new Set<string>();
  const localTypes = new Map<string, ValueType>();
  const locals = () =>
    new NameAllocator([...LOCAL_RESERVED, ...CLASS_RESERVED, ...reserved, ...memberName.values()]);

  /** The state object as an outside reader reaches it; undefined inside it. */
  let self: Expr | undefined;
  const on = (m: string) => (self ? member(self, m) : name(m));
  /** Storage as `env` reads it: a staged field reads its pending local. */
  const storage = (kind: string, id: string, env: DartEnv | undefined): Expr => {
    if (kind === 'prop') return host.prop(body.props.find((p) => p.id === id)!.name, self);
    const pending = env?.staged.get(id);
    return pending ? name(pending) : on(memberName.get(id)!);
  };

  const requested = new Set<string>();
  const actionIds = new Set<string>();
  const taskIds = new Set<string>();
  const markActionRequested = (fnId: string) => {
    actionIds.add(fnId);
    requested.add(fnId);
  };
  const markTaskRequested = (fnId: string) => {
    taskIds.add(fnId);
    requested.add(fnId);
  };

  const exprLowerer = createDartExprLowerer({
    unit,
    body,
    host,
    data,
    byId,
    localTypes,
    memberName,
    readContexts,
    dataOf,
    type,
    sameHelper,
    isTokens,
    isPresence,
    on,
    storage,
    invoke: (id, args, env) => invoke(id, args, env),
    methodName,
    locals,
    markCasts: () => {
      casts = true;
    },
    markActionRequested,
    markTaskRequested,
  });

  const invoke = (id: string, args: Expr[], env: DartEnv | undefined): Expr => {
    const behavior = byId.get(id);
    const leaf = args.length
      ? undefined
      : inlined(id)
        ? (pureReturnExpr(behavior) ?? trivialPureValue(behavior))
        : trivialPureValue(behavior);
    if (leaf) return exprLowerer.expr(leaf, env);
    const local = env?.helpers.get(id);
    if (local) return call(name(local), args);
    requested.add(id);
    return call(on(methodName(id)), args);
  };
  const actionCall = (id: string): Expr => {
    markActionRequested(id);
    return call(name(methodName(id)));
  };

  const emitCommit = (s: Extract<IrStmt, { kind: 'commit' }>, ctx: DartEnv): void => {
    const affected = affectedObservers(info.observers, s.fields);
    const before = new Map<string, string>();
    for (const observer of affected) {
      for (const watched of observer.watched) {
        if (before.has(watched)) continue;
        const snapshot = ctx.names.take('beforeCommit');
        before.set(watched, snapshot);
        ctx.out.push({ kind: 'final', name: snapshot, init: invoke(watched, [], undefined) });
      }
    }
    for (const id of s.fields) {
      const pending = ctx.staged.get(id);
      if (pending)
        ctx.out.push({
          kind: 'expr',
          expr: bin('=', name(memberName.get(id)!), name(pending)),
        });
    }
    if (s.fields.some((id) => info.renderReads.has(id))) ctx.out.push(host.repaint());
    const after = new Map<string, string>();
    for (const watched of before.keys()) {
      const snapshot = ctx.names.take('afterCommit');
      after.set(watched, snapshot);
      ctx.out.push({ kind: 'final', name: snapshot, init: invoke(watched, [], undefined) });
      const sync = host.observerBaseline?.(watched, name(snapshot));
      if (sync) ctx.out.push(sync);
    }
    for (const observer of affected) {
      const changed = ctx.names.take('observerChanged');
      const checks = observer.watched.map((watched): Expr => {
        const watchedType = byId.get(watched)!.binding.type;
        return {
          kind: 'unary',
          op: '!',
          expr: call(name(sameHelper(watchedType)), [
            name(before.get(watched)!),
            name(after.get(watched)!),
          ]),
        };
      });
      ctx.out.push({
        kind: 'final',
        name: changed,
        init: checks.slice(1).reduce((acc, check) => bin('||', acc, check), checks[0]!),
      });
      ctx.out.push({
        kind: 'if',
        cond: name(changed),
        then: [{ kind: 'expr', expr: actionCall(observer.fn) }],
      });
    }
    for (const effect of s.effects) deliverCommitEffect(exprLowerer.capsContext, effect, ctx);
    if (ctx.task && s.effects.length && host.checkpoint) ctx.out.push(host.checkpoint());
  };

  const queue = queueName
    ? {
        name: queueName,
        type: { name: host.support('ProtoActionDispatcher') },
        init: call(name('ProtoActionDispatcher'), [{ kind: 'arrow', value: host.alive() }]),
      }
    : undefined;

  const methodCtx: DartMethodContext = {
    body,
    info,
    host,
    data,
    byId,
    liveFields,
    memberName,
    localTypes,
    queue,
    type,
    methodName,
    locals,
    flow: (stmts, env, fn) => flow(stmts, env, fn),
  };

  const flowCtx: DartFlowContext = {
    ...methodCtx,
    capsContext: exprLowerer.capsContext,
    dataOf,
    expr: exprLowerer.expr,
    typeOf: exprLowerer.typeOf,
    constBool: exprLowerer.constBool,
    narrow: exprLowerer.narrow,
    pureExpr: exprLowerer.pureExpr,
    invoke,
    emitCommit,
  };

  const flow = (stmts: readonly IrStmt[], env: DartEnv, fn: Behavior): boolean => {
    const facts = info.behaviors.get(fn.binding.id)!;
    const usedLocals = liveLocals.get(fn.binding.id) ?? facts.usedLocals;
    return emitFlow<DartEnv, TaskJoin>(stmts, env, {
      leaf: (s, ctx) => lowerLeafStmt(flowCtx, s, ctx, usedLocals),
      scope: (s, ctx, inner) => lowerScopeStmt(s, ctx, facts, inner),
      branch: (s, ctx, _split, _join, arm) => lowerBranchStmt(flowCtx, s, ctx, arm, usedLocals),
      ...(env.task ? { task: createTaskFlowHandlers(flowCtx, env, usedLocals) } : {}),
    });
  };

  const method = (fn: Behavior, mode: 'pure' | 'action' | 'task'): Member =>
    lowerDartMethod(methodCtx, fn, mode);

  const actionMethods = new Map<string, Member>();
  const synchronousMethods = new Map<string, Member>();
  const actions = body.actions.map((a): DartAction => {
    const fn = byId.get(a.fn)!;
    const direct = queue && a.convention === 'synchronous';
    const table = direct ? synchronousMethods : actionMethods;
    if (!table.has(a.fn)) {
      const lowered = lowerDartMethod(methodCtx, fn, 'action', !!direct);
      if (lowered.kind !== 'method') throw new Error('Expected an action method.');
      table.set(
        a.fn,
        direct ? { ...lowered, name: `_${members.take(`sync_${a.name}`)}` } : lowered
      );
    }
    const m = table.get(a.fn) as Extract<Member, { kind: 'method' }>;
    return { name: a.name, member: m.name, params: m.params!, ret: m.ret! };
  });

  return {
    body,
    info,
    actions,
    data,
    queue,
    entry: (fn) => {
      // Every entry of a serialized body runs behind the dispatcher.
      if (queue && byId.get(fn)?.phase === 'action') {
        if (!actionMethods.has(fn)) actionMethods.set(fn, method(byId.get(fn)!, 'action'));
      } else if (!actionMethods.has(fn)) requested.add(fn);
      return name(methodName(fn));
    },
    get casts() {
      return casts;
    },
    type,
    sameHelper,
    literal,
    numberInvalid: (val, spec) => dartNumberInvalid(host, val, spec),
    numberListInvalid: (list, spec) => dartNumberListInvalid(host, list, spec),
    value: (fn, receiver, args = []) => {
      self = receiver;
      try {
        return invoke(fn, args, undefined);
      } finally {
        self = undefined;
      }
    },
    actionCall,
    fieldName: (id) => memberName.get(id)!,
    memberNames: () => [...memberName.values()],
    fields: () =>
      body.fields
        .filter((f) => liveFields.has(f.binding.id))
        .map((f) => ({
          id: f.binding.id,
          name: memberName.get(f.binding.id)!,
          type: type(f.binding.type),
          written: info.writtenFields.has(f.binding.id),
          init: invoke(f.init, [], undefined),
        })),
    contexts: () =>
      body.consumes.map((c) => {
        const keyType = unit.ir.keys.find((k) => k.binding.id === c.key)?.binding.type;
        return {
          id: c.binding.id,
          key: c.key,
          name: c.binding.name,
          member: memberName.get(c.binding.id)!,
          type: type(c.optional && keyType ? keyType : c.binding.type),
          read: readContexts.has(c.binding.id),
          optional: Boolean(c.optional),
        };
      }),
    methods: () => {
      const out = new Map<string, Member>();
      for (
        let pending = [...requested].filter((id) => !actionMethods.has(id));
        pending.length;
        pending = [...requested].filter((id) => !out.has(id) && !actionMethods.has(id))
      )
        for (const id of pending)
          out.set(
            id,
            method(
              byId.get(id)!,
              taskIds.has(id) || byId.get(id)?.phase === 'task'
                ? 'task'
                : actionIds.has(id)
                  ? 'action'
                  : 'pure'
            )
          );
      const order = (id: string) => body.behaviors.indexOf(byId.get(id)!);
      return [...out.keys(), ...actionMethods.keys()]
        .sort((a, b) => order(a) - order(b))
        .map((id) => out.get(id) ?? actionMethods.get(id)!)
        .concat([...synchronousMethods.values()]);
    },
  };
}
