/**
 * Native Dart lowering of one unscoped component body without context, children, tasks, input
 * events or capabilities. It supports transactional actions, staged writes, deferred emit
 * effects, observers, controlled inputs, lifecycle actions and portable data classes. A host
 * binds the lowered pieces to its framework.
 */
import {
  bitsToNumber,
  componentBodies,
  lookupDataType,
  viewNodes,
  type Behavior,
  type ComponentBody,
  type DataType,
  type Expr as IrExpr,
  type LiteralValue,
  type Stmt as IrStmt,
  type ValueType,
} from '../ir.ts';
import {
  affectedObservers,
  trivialPureValue,
  type BehaviorFacts,
  type BodyAnalysis,
  type LoweredUnit,
} from '../middle.ts';
import { NameAllocator } from './code-writer.ts';
import type { Arg, Expr, Member, Param, Stmt, Type } from './dart-ast.ts';
import { DartData } from './dart-data.ts';
import { CLASS_RESERVED, LOCAL_RESERVED } from './dart-names.ts';
import { emitFlow } from './flow.ts';

const SCALARS = new Set<ValueType>(['bool', 'number', 'text']);
const LEAF = /^(lit|ref|prop|state|capture)$/;

/** Whether a unit is inside the native Dart cohort; decided from structure and facts only. */
export function supportsDartModule(unit: LoweredUnit): boolean {
  const ir = unit.ir,
    info = unit.bodies.get(ir.id)!;
  if (
    componentBodies(ir).length !== 1 ||
    ir.families?.length ||
    ir.domains?.length ||
    unit.reachedExterns.length ||
    ir.tasks.length ||
    // A press commit calls its entry from the gesture callback, with nothing to pass or answer.
    ir.connections?.some(
      (c) =>
        c.event !== 'press.commit' ||
        c.scope ||
        c.payload ||
        c.response ||
        ir.behaviors.some((fn) => fn.binding.id === c.fn && fn.params.length)
    ) ||
    ir.capabilities.length ||
    ir.controlled?.some((pair) => pair.local === undefined) ||
    ((ir.consumes.length || ir.provides.length) && ir.actions.length > 0) ||
    ir.props.some((p) => p.controlMode === 'fixed-instance') ||
    // A unit context key has no Dart value type for provideValue / ProtoContextSource.
    ir.keys.some((k) => k.binding.type === 'unit') ||
    !ir.types.every((t) => dataAdmitted(ir.types, t))
  )
    return false;
  for (const node of viewNodes(ir.view)) {
    if (node.kind === 'text' || node.kind === 'slot') continue;
    if (node.kind !== 'element' || node.tag === 'native-control' || node.activate || node.tabIndex)
      return false;
  }
  // Written storage that nothing reads waits for dead-store elimination in the middle end.
  const read = new Set([...info.behaviors.values()].flatMap((f) => [...f.reads]));
  if ([...info.writtenFields].some((id) => !read.has(id))) return false;
  return ir.behaviors.every((fn) => {
    const facts = info.behaviors.get(fn.binding.id);
    if (!facts) return true;
    if ([...facts.capOps].some((op) => op !== 'text.contains')) return false;
    if (fn.phase === 'pure' || fn.phase === 'init') return true;
    return (
      fn.phase === 'action' &&
      facts.execution.resolved &&
      !facts.starts.size &&
      !facts.cancels.size &&
      // A list argument would need a snapshot of the caller's list.
      fn.params.every((p) => p.type !== 'tokens')
    );
  });
}

/** Value classes hold scalars, literals, other value classes and their presence, and a record
 * field may hold a list, which it copies; a nested presence has no Dart spelling. */
function dataAdmitted(types: readonly DataType[], dt: DataType): boolean {
  const value = (t: ValueType, optional = true): boolean => {
    if (SCALARS.has(t)) return true;
    const inner = lookupDataType(types, t);
    if (!inner || inner.kind === 'text-list' || inner.kind === 'part' || inner.kind === 'parts')
      return false;
    return inner.kind !== 'presence' || (optional && value(inner.value, false));
  };
  if (dt.kind === 'text-literal') return true;
  if (dt.kind === 'presence') return value(dt.value, false);
  if (dt.kind === 'record') return dt.fields.every((f) => f.type === 'tokens' || value(f.type));
  // A field carried by multiple union cases would need a case-specific access path.
  if (dt.kind === 'tagged') {
    const fields = dt.cases.flatMap((c) => {
      const payload = lookupDataType(types, c.payload);
      return payload?.kind === 'record' ? payload.fields.map((f) => f.name) : [];
    });
    return new Set(fields).size === fields.length && dt.cases.every((c) => value(c.payload));
  }
  return false;
}

export interface DartHost {
  /** The current value of an input, read from the state object or from `self`. */
  prop(name: string, self?: Expr): Expr;
  /** Statement that publishes a repaint after a commit the view reads. */
  repaint(): Stmt;
  /** Expression thrown by a failed action. */
  failure(reason: string): Expr;
  /** Result type and value of a completed action. */
  completedType(type: Type): Type;
  completed(type: Type, value: Expr): Expr;
  /** Wrap an action body in the host's dispatcher when transactional serialization is active. */
  dispatch?(ret: Type, body: Stmt[]): Expr;
  /** Deliver one committed signal effect inside an active transaction. */
  emit(signal: string, value?: Expr): Stmt;
  /** Update a cached input-observer baseline after a state commit, if tracked by the host. */
  observerBaseline?(watched: string, value: Expr): Stmt | undefined;
  /** A support library symbol; the host imports the library once one is used. */
  support(name: string): string;
}

export interface DartAction {
  name: string;
  member: string;
  params: Param[];
  ret: Type;
}

export interface DartContext {
  id: string;
  key: string;
  name: string;
  member: string;
  type: Type;
  read: boolean;
}

/** One lowered component, read by its host. */
export interface DartBody {
  readonly body: ComponentBody;
  readonly info: BodyAnalysis;
  readonly actions: readonly DartAction[];
  type(t: ValueType, generic?: boolean): Type;
  sameHelper(t: ValueType): string;
  readonly data: DartData;
  /** Whether a payload read casts a union the IR did not narrow. */
  readonly casts: boolean;
  literal(lit: LiteralValue): Expr;
  /** A nullary behavior's current value: its leaf inlined, else a call of its method; read
   * through `self` when given, from inside the state object otherwise. */
  value(fn: string, self?: Expr): Expr;
  /** Call an internal nullary action (lifecycle hook or observer), marking it for emission. */
  actionCall(fn: string): Expr;
  /** Private State field name for a declared field ID. */
  fieldName(id: string): string;
  /** All private State member names allocated for fields and behaviors. */
  memberNames(): readonly string[];
  /** Each field something reads: its private name, type and whether an action writes it. */
  fields(): { id: string; name: string; type: Type; written: boolean; init: Expr }[];
  /** Each consumed context binding and whether any emitted expression read it. */
  contexts(): DartContext[];
  /** The method a press connection calls, as a tear-off: the action's own method for a public
   * action, else a direct method returning the entry's value. */
  entry(fn: string): Expr;
  /** Methods of every behavior a lowered piece reached; call after the host lowered its own. */
  methods(): Member[];
}

const BIN: Record<string, Extract<Expr, { kind: 'binary' }>['op']> = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
  concat: '+',
  lt: '<',
  lte: '<=',
  gt: '>',
  gte: '>=',
  and: '&&',
  or: '||',
};

const name = (n: string): Expr => ({ kind: 'name', name: n });
const call = (fn: Expr, args: Arg[] = []): Expr => ({ kind: 'call', fn, args });
const member = (on: Expr, n: string): Expr => ({ kind: 'member', on, name: n });
const bin = (op: Extract<Expr, { kind: 'binary' }>['op'], left: Expr, right: Expr): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});
const isNull = (e: Expr, present: boolean) => bin(present ? '!=' : '==', e, { kind: 'null' });

interface EffectSlot {
  name?: string;
  operands: readonly ValueType[];
}

interface Env {
  locals: Map<string, Expr>;
  /** Locals Dart has already promoted to non-null. */
  promoted: Set<string>;
  /** Union locals a switch case has promoted to the case's subclass. */
  cases: Map<string, string>;
  names: NameAllocator;
  labels: Map<string, string>;
  slots: Map<string, EffectSlot>;
  pending?: Map<string, string>;
  discarded?: Set<string>;
  functions?: Map<string, string>;
  usedFunctions?: Set<string>;
  prepared?: Map<string, string>;
  out: Stmt[];
  action?: Type;
}

export function lowerDartBody(
  unit: LoweredUnit,
  host: DartHost,
  reserved: string[],
  members = new NameAllocator([])
): DartBody {
  const body: ComponentBody = unit.ir;
  const info = unit.bodies.get(body.id)!;
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const dataOf = (t: ValueType | undefined) => (t ? lookupDataType(unit.ir.types, t) : undefined);
  const data = new DartData(
    unit.ir,
    body.name,
    reserved,
    (t) => {
      if (t === 'unit') return { name: 'void' };
      if (t === 'tokens') return { name: 'List', args: [{ name: 'String' }] };
      if (t === 'bool') return { name: 'bool' };
      if (t === 'number') return { name: 'double' };
      return { name: 'String' };
    },
    host.support
  );
  const type = (t: ValueType, generic = false): Type =>
    generic && t === 'unit' ? { name: 'Null' } : data.type(t);
  const sameHelper = (t: ValueType): string => {
    if (t === 'number') return host.support('sameNumber');
    if (t === 'tokens') return host.support('sameTokens');
    const dt = dataOf(t);
    if (dt?.kind === 'presence' && dt.value === 'number') return host.support('sameOptNumber');
    return host.support('sameValue');
  };
  let casts = false;
  const isTokens = (t: ValueType | undefined) => t === 'tokens';
  const isPresence = (t: ValueType | undefined) => !!t && dataOf(t)?.kind === 'presence';

  const strings = (values: readonly string[]): Expr => ({
    kind: 'list',
    const: true,
    type: { name: 'String' },
    items: values.map((value) => ({ kind: 'string', value })),
  });
  const literal = (lit: LiteralValue): Expr => {
    if (lit.kind === 'bool') return { kind: 'bool', value: lit.value };
    if (lit.kind === 'text') return { kind: 'string', value: lit.value };
    if (lit.kind === 'tokens') return strings(lit.values);
    const v = bitsToNumber(lit.bits);
    return v < 0 && Number.isFinite(v)
      ? { kind: 'unary', op: '-', expr: { kind: 'double', value: -v } }
      : { kind: 'double', value: v };
  };

  // A constant nothing reads needs no storage.
  const read = new Set([...info.behaviors.values()].flatMap((f) => [...f.reads]));
  const memberName = new Map<string, string>();
  // Named up front so no local can shadow a member; an inlined leaf needs no method.
  for (const c of body.consumes)
    memberName.set(c.binding.id, `_${members.take(`ctx_${c.binding.name}`)}`);
  for (const f of body.fields) memberName.set(f.binding.id, `_${members.take(f.binding.name)}`);
  for (const fn of body.behaviors)
    if (!trivialPureValue(fn)) memberName.set(fn.binding.id, `_${members.take(fn.binding.name)}`);
  const methodName = (id: string) => memberName.get(id)!;
  const readContexts = new Set<string>();
  /** The state object as an outside reader reaches it; undefined inside it. */
  let self: Expr | undefined;
  const on = (m: string) => (self ? member(self, m) : name(m));
  const storage = (kind: string, id: string, env?: Env): Expr => {
    if (kind === 'prop') return host.prop(body.props.find((p) => p.id === id)!.name, self);
    if (kind === 'state' && env?.pending?.has(id)) return name(env.pending.get(id)!);
    return on(memberName.get(id)!);
  };

  const requested = new Set<string>();
  const invoke = (id: string, args: Expr[], env?: Env): Expr => {
    const leaf = args.length ? undefined : trivialPureValue(byId.get(id));
    if (leaf) return expr(leaf, env);
    const localFn = env?.functions?.get(id);
    if (localFn) {
      env?.usedFunctions?.add(id);
      return call(name(localFn), args);
    }
    requested.add(id);
    return call(on(methodName(id)), args);
  };
  const actionCall = (id: string): Expr => {
    requested.add(id);
    return call(name(methodName(id)));
  };

  /** Static type of an expression where lowering depends on it. */
  const typeOf = (e: IrExpr, env: Env | undefined): ValueType | undefined => {
    switch (e.kind) {
      case 'lit':
        return e.value.kind;
      case 'prop':
        return body.props.find((p) => p.id === e.id)?.type;
      case 'state':
      case 'capture':
        return body.fields.find((f) => f.binding.id === e.id)?.binding.type;
      case 'context':
        return body.consumes.find((c) => c.binding.id === e.id)?.binding.type;
      case 'derived':
      case 'call':
        return byId.get(e.kind === 'call' ? e.fn : e.id)?.binding.type;
      case 'ref':
        return env && localTypes.get(e.id);
      case 'prepared':
        return env?.slots.get(e.slot)?.operands[e.index];
      case 'cond':
        return typeOf(e.then, env) ?? typeOf(e.else, env);
      case 'field': {
        const dt = dataOf(typeOf(e.value, env));
        if (dt?.kind === 'presence') return dt.value;
        if (dt?.kind === 'record') return dt.fields.find((f) => f.name === e.field)?.type;
        if (dt?.kind === 'tagged') {
          const hit = carriers(dt, e.field, caseOf(e.value, env))[0];
          const payload = dataOf(hit?.payload);
          return payload?.kind === 'record'
            ? payload.fields.find((f) => f.name === e.field)?.type
            : undefined;
        }
        return undefined;
      }
      case 'record':
      case 'tagged':
        return e.type;
      case 'list':
        return 'tokens';
      default:
        return undefined;
    }
  };
  const localTypes = new Map<string, ValueType>();
  /** The case a switch has narrowed a union local to. */
  const caseOf = (e: IrExpr, env: Env | undefined) =>
    e.kind === 'ref' ? env?.cases.get(e.id) : undefined;
  /** The cases of a union whose record payload has the field, within the narrowed case. */
  const carriers = (dt: Extract<DataType, { kind: 'tagged' }>, field: string, tag?: string) =>
    dt.cases.filter((c) => {
      const payload = dataOf(c.payload);
      return (
        (!tag || c.tag === tag) &&
        payload?.kind === 'record' &&
        payload.fields.some((f) => f.name === field)
      );
    });

  /** The presence a test checks and whether it holds when the test does. */
  const presenceTest = (e: IrExpr, env: Env | undefined) => {
    if (e.kind === 'hasValue') return { value: e.value, present: true };
    if (
      e.kind === 'bin' &&
      (e.op === 'eq' || e.op === 'neq') &&
      e.left.kind === 'tag' &&
      e.right.kind === 'lit' &&
      e.right.value.kind === 'text' &&
      isPresence(typeOf(e.left.value, env))
    )
      return {
        value: e.left.value,
        present: (e.right.value.value === 'present') === (e.op === 'eq'),
      };
    return undefined;
  };
  /** Dart promotes through `&&` when true and through `||` when false. */
  const narrow = (test: IrExpr, truthy: boolean, env: Env): Env => {
    if (test.kind === 'bin' && test.op === (truthy ? 'and' : 'or'))
      return narrow(test.right, truthy, narrow(test.left, truthy, env));
    if (test.kind === 'unary' && test.op === 'not') return narrow(test.value, !truthy, env);
    const check = presenceTest(test, env);
    if (!check || check.present !== truthy || check.value.kind !== 'ref') return env;
    return { ...env, promoted: new Set(env.promoted).add(check.value.id) };
  };

  const expr = (e: IrExpr, env: Env | undefined): Expr => {
    const sub = (x: IrExpr) => expr(x, env);
    switch (e.kind) {
      case 'lit':
        return literal(e.value);
      case 'ref':
        return env!.locals.get(e.id)!;
      case 'prepared': {
        const prepared = env?.prepared?.get(e.slot);
        if (!prepared)
          throw new Error('prepared operand has no active effect guard in Dart lowering');
        return member(name(prepared), `$${e.index + 1}`);
      }
      case 'prop':
      case 'state':
      case 'capture':
        return storage(e.kind, e.id, env);
      case 'context':
        readContexts.add(e.id);
        return call(member(on(memberName.get(e.id)!), 'read'));
      case 'derived':
        return invoke(e.id, [], env);
      case 'call':
        return invoke(e.fn, e.args.map(sub), env);
      case 'unary':
        return { kind: 'unary', op: e.op === 'not' ? '!' : '-', expr: sub(e.value) };
      case 'hasValue':
        return isNull(sub(e.value), true);
      case 'tag': {
        const dt = dataOf(typeOf(e.value, env));
        if (dt?.kind === 'tagged') return member(sub(e.value), dt.discriminant);
        if (dt?.kind !== 'presence')
          throw new Error('a tag of an untyped value reached Dart lowering');
        return {
          kind: 'cond',
          test: isNull(sub(e.value), true),
          then: { kind: 'string', value: 'present' },
          else: { kind: 'string', value: 'omitted' },
        };
      }
      case 'field': {
        const t = typeOf(e.value, env);
        const dt = dataOf(t);
        const v = sub(e.value);
        if (dt?.kind === 'record') return member(v, e.field);
        if (dt?.kind === 'tagged') {
          if (e.field === dt.discriminant) return member(v, e.field);
          const narrowed = caseOf(e.value, env);
          const hits = carriers(dt, e.field, narrowed);
          if (hits.length !== 1)
            throw new Error('a field several union cases carry is not admitted to Dart lowering');
          if (!narrowed) casts = true;
          const on: Expr = narrowed
            ? v
            : { kind: 'as', expr: v, type: data.variant(t!, hits[0]!.tag) };
          return member(member(on, data.payload(t!)), e.field);
        }
        return e.value.kind === 'ref' && env?.promoted.has(e.value.id)
          ? v
          : { kind: 'postfix', op: '!', expr: v };
      }
      case 'record': {
        const recordType = type(e.type);
        if (!('name' in recordType)) throw new Error('record type has no Dart class name');
        return call(
          name(recordType.name),
          e.fields.map((f) => ({ kind: 'named', name: f.name, value: sub(f.value) }))
        );
      }
      case 'tagged':
        if (dataOf(e.type)?.kind === 'tagged') {
          const variantType = data.variant(e.type, e.tag);
          if (!('name' in variantType)) throw new Error('union variant has no Dart class name');
          return call(name(variantType.name), [sub(e.payload)]);
        }
        return e.tag === 'omitted' ? { kind: 'null' } : sub(e.payload);
      case 'list':
        return e.items.length
          ? {
              kind: 'call',
              fn: member(
                { kind: 'name', name: 'List', types: [{ name: 'String' }] },
                'unmodifiable'
              ),
              args: [{ kind: 'list', type: { name: 'String' }, items: e.items.map(sub) }],
            }
          : strings([]);
      case 'cond': {
        // Dart reports the arm a constant test never takes as dead code.
        if (e.test.kind === 'lit' && e.test.value.kind === 'bool')
          return expr(e.test.value.value ? e.then : e.else, env);
        const t = env ? narrow(e.test, true, env) : env;
        const f = env ? narrow(e.test, false, env) : env;
        return { kind: 'cond', test: sub(e.test), then: expr(e.then, t), else: expr(e.else, f) };
      }
      case 'bin': {
        const l = sub(e.left),
          r =
            env && (e.op === 'and' || e.op === 'or')
              ? expr(e.right, narrow(e.left, e.op === 'and', env))
              : sub(e.right);
        const t = e.operandType ?? typeOf(e.left, env);
        if (e.op === 'mod') return call(member(l, 'remainder'), [r]);
        if (e.op === 'eq' || e.op === 'neq') {
          const check = presenceTest(e, env);
          if (check) return isNull(sub(check.value), check.present);
          if (isTokens(t)) {
            const same = call(name(host.support('sameTokens')), [l, r]);
            return e.op === 'eq' ? same : { kind: 'unary', op: '!', expr: same };
          }
          return bin(e.op === 'eq' ? '==' : '!=', l, r);
        }
        // Text order is UTF-16 code-unit order in JavaScript and in Dart's compareTo.
        if (t === 'text' && /^(lt|lte|gt|gte)$/.test(e.op))
          return bin(BIN[e.op]!, call(member(l, 'compareTo'), [r]), { kind: 'int', value: 0 });
        return bin(BIN[e.op]!, l, r);
      }
      case 'capOp':
        return call(member(sub(e.args[0]!), 'contains'), [sub(e.args[1]!)]);
    }
  };

  const fork = (env: Env, out: Stmt[], extra: Partial<Env> = {}): Env => ({
    ...env,
    locals: new Map(env.locals),
    promoted: new Set(env.promoted),
    cases: new Map(env.cases),
    out,
    ...extra,
  });

  const emitCommit = (s: Extract<IrStmt, { kind: 'commit' }>, ctx: Env): void => {
    const affected = affectedObservers(info.observers, s.fields);
    const before = new Map<string, string>();
    for (const obs of affected) {
      for (const watched of obs.watched) {
        if (before.has(watched)) continue;
        const snap = ctx.names.take('beforeCommit');
        before.set(watched, snap);
        ctx.out.push({ kind: 'final', name: snap, init: invoke(watched, []) });
      }
    }
    for (const id of s.fields) {
      const staged = ctx.pending?.get(id);
      if (staged)
        ctx.out.push({ kind: 'expr', expr: bin('=', name(memberName.get(id)!), name(staged)) });
    }
    if (s.fields.some((id) => info.renderReads.has(id))) ctx.out.push(host.repaint());
    const after = new Map<string, string>();
    for (const watched of before.keys()) {
      const snap = ctx.names.take('afterCommit');
      after.set(watched, snap);
      ctx.out.push({ kind: 'final', name: snap, init: invoke(watched, []) });
      const sync = host.observerBaseline?.(watched, name(snap));
      if (sync) ctx.out.push(sync);
    }
    const notifications = affected.map((obs) => {
      const changed = ctx.names.take('observerChanged');
      const checks = obs.watched.map((watched): Expr => {
        const wType = byId.get(watched)!.binding.type;
        return {
          kind: 'unary',
          op: '!',
          expr: call(name(sameHelper(wType)), [
            name(before.get(watched)!),
            name(after.get(watched)!),
          ]),
        };
      });
      ctx.out.push({
        kind: 'final',
        name: changed,
        init: checks.reduce((acc, cur) => bin('||', acc, cur)),
      });
      return { changed, fn: obs.fn };
    });
    // Reserve observer order before effects can enqueue host reentry.
    for (const { changed, fn } of notifications) {
      ctx.out.push({
        kind: 'if',
        cond: name(changed),
        then: [{ kind: 'expr', expr: actionCall(fn) }],
      });
    }
    for (const effect of s.effects) {
      if (effect.kind !== 'emit')
        throw new Error(`${effect.effect} committed effects are not admitted to Dart lowering`);
      const sig = body.signals.find((entry) => entry.id === effect.target)!;
      const deliver = (effectEnv: Env): Stmt =>
        host.emit(sig.name, sig.type === 'unit' ? undefined : expr(effect.value, effectEnv));
      if (!effect.guard) {
        ctx.out.push(deliver(ctx));
        continue;
      }
      const slot = ctx.slots.get(effect.guard);
      if (!slot?.name) throw new Error('committed effect has no Dart operand slot');
      const snap = ctx.names.take('effectSnapshot');
      ctx.out.push({ kind: 'final', name: snap, init: name(slot.name) });
      ctx.out.push({ kind: 'expr', expr: bin('=', name(slot.name), { kind: 'null' }) });
      if (!slot.operands.length) {
        ctx.out.push({
          kind: 'if',
          cond: name(snap),
          pattern: { kind: 'emptyRecord' },
          then: [deliver(ctx)],
        });
      } else {
        const prep = ctx.names.take('preparedEffect');
        const recType: Type = { record: slot.operands.map((t) => type(t, true)) };
        const effectEnv: Env = { ...ctx, prepared: new Map([[effect.guard, prep]]) };
        ctx.out.push({
          kind: 'if',
          cond: name(snap),
          pattern: { kind: 'typedVar', type: recType, name: prep },
          then: [deliver(effectEnv)],
        });
      }
    }
  };

  const flow = (stmts: readonly IrStmt[], env: Env, fn: Behavior): boolean => {
    const facts = info.behaviors.get(fn.binding.id)!;
    return emitFlow<Env, never>(stmts, env, {
      leaf: (s, ctx) => {
        if (s.kind === 'let') {
          const value = expr(s.value, ctx);
          if (!facts.usedLocals.has(s.binding.id)) {
            if (!LEAF.test(s.value.kind)) ctx.out.push({ kind: 'expr', expr: value });
            return;
          }
          const local = ctx.names.take(s.binding.name);
          ctx.locals.set(s.binding.id, name(local));
          localTypes.set(s.binding.id, s.binding.type);
          ctx.out.push({ kind: 'final', name: local, init: value });
        } else if (s.kind === 'effect-slot') {
          const slotName = facts.usedLocals.has(s.id) ? ctx.names.take(s.name) : undefined;
          ctx.slots.set(s.id, { name: slotName, operands: s.operands });
          if (slotName)
            ctx.out.push({
              kind: 'var',
              name: slotName,
              type: { record: s.operands.map((t) => type(t, true)), nullable: true },
            });
        } else if (s.kind === 'prepare') {
          const slot = ctx.slots.get(s.slot);
          if (!slot) throw new Error('prepared effect has no Dart operand slot');
          const values = s.values.map((v) => expr(v, ctx));
          if (slot.name)
            ctx.out.push({
              kind: 'expr',
              expr: bin('=', name(slot.name), { kind: 'record', items: values }),
            });
          else
            s.values.forEach((v, idx) => {
              if (!LEAF.test(v.kind))
                ctx.out.push({
                  kind: 'block',
                  body: [{ kind: 'final', name: '_', init: values[idx]! }],
                });
            });
        } else if (s.kind === 'exit') {
          ctx.out.push({ kind: 'break', label: ctx.labels.get(s.label)! });
        } else if (s.kind === 'set') {
          if (ctx.discarded?.has(s.target)) {
            if (!LEAF.test(s.value.kind))
              ctx.out.push({
                kind: 'block',
                body: [{ kind: 'final', name: '_', init: expr(s.value, ctx) }],
              });
            return;
          }
          ctx.out.push({
            kind: 'expr',
            expr: bin(
              '=',
              name(ctx.pending?.get(s.target) ?? memberName.get(s.target)!),
              expr(s.value, ctx)
            ),
          });
        } else if (s.kind === 'call' && (!s.effect || s.effect === 'invoke')) {
          const callee = byId.get(s.fn)!;
          if (callee.phase !== 'pure' && callee.phase !== 'init')
            throw new Error('an action invocation reached Dart lowering unresolved');
          ctx.out.push({
            kind: 'expr',
            expr: invoke(
              s.fn,
              s.args.map((a) => expr(a, ctx)),
              ctx
            ),
          });
        } else if (s.kind === 'commit') {
          emitCommit(s, ctx);
        } else if (s.kind === 'fail') {
          ctx.out.push({ kind: 'expr', expr: { kind: 'throw', expr: host.failure(s.reason) } });
        } else if (s.kind === 'return') {
          const value = s.value ? expr(s.value, ctx) : undefined;
          ctx.out.push({
            kind: 'return',
            value: ctx.action ? host.completed(ctx.action, value ?? { kind: 'null' }) : value,
          });
        } else {
          throw new Error(`${s.kind} statements are not admitted to Dart lowering`);
        }
      },
      scope: (s, ctx, inner) => {
        if (!facts.exitedScopes.has(s.label)) return inner(s.body, ctx);
        const label = ctx.names.take('scope');
        const out: Stmt[] = [];
        inner(s.body, fork(ctx, out, { labels: new Map(ctx.labels).set(s.label, label) }));
        ctx.out.push({ kind: 'block', label, body: out });
        return false;
      },
      branch: (s, ctx, _split, _join, arm) => {
        const sub = (stmts: readonly IrStmt[], next: Env) => {
          const out: Stmt[] = [];
          const done = arm(stmts, fork(next, out));
          return [out, done] as const;
        };
        if (s.kind === 'if' && s.test.kind === 'lit' && s.test.value.kind === 'bool')
          return arm(s.test.value.value ? s.then : s.else, ctx);
        if (s.kind === 'if') {
          const [then, left] = sub(s.then, narrow(s.test, true, ctx));
          const [other, right] = sub(s.else, narrow(s.test, false, ctx));
          ctx.out.push({
            kind: 'if',
            cond: expr(s.test, ctx),
            then,
            ...(other.length ? { else: other } : {}),
          });
          return left && right;
        }
        if (s.mode !== 'presence') return union(s, ctx, arm, facts);
        // Presence match: `if (v case final x?)` binds the present value.
        const present = s.cases.find((c) => c.tag === 'present');
        const absent = s.cases.find((c) => c.tag === 'omitted');
        const subject = expr(s.value, ctx);
        const bound = present?.binding && facts.usedLocals.has(present.binding.id);
        const inner = fork(ctx, []);
        let bind: string | undefined;
        if (bound) {
          bind = ctx.names.take(present.binding!.name);
          inner.locals.set(present.binding!.id, name(bind));
          localTypes.set(present.binding!.id, present.binding!.type);
        }
        if (s.value.kind === 'ref') inner.promoted.add(s.value.id);
        const [some, left] = sub(present?.body ?? [], inner);
        const [none, right] = sub(absent?.body ?? [], ctx);
        ctx.out.push({
          kind: 'if',
          cond: bind ? subject : isNull(subject, true),
          bind,
          then: some,
          ...(none.length ? { else: none } : {}),
        });
        return left && right;
      },
    });
  };

  const enterStaged = (facts: BehaviorFacts, env: Env): (() => void) => {
    const pending = new Map<string, string>();
    const discarded = new Set<string>();
    for (const id of facts.writes) {
      if (!facts.reads.has(id) && !facts.publishedFields.has(id)) {
        discarded.add(id);
        continue;
      }
      const field = body.fields.find((entry) => entry.binding.id === id)!;
      const local = env.names.take(`pending_${field.binding.name}`);
      pending.set(id, local);
      env.out.push({ kind: 'var', name: local, init: name(memberName.get(id)!) });
    }
    env.pending = pending;
    env.discarded = discarded;
    if (!pending.size) return () => {};
    const selected = new Set<string>();
    const ordered: Behavior[] = [];
    const visit = (id: string) => {
      if (selected.has(id)) return;
      const behavior = byId.get(id);
      const summary = info.behaviors.get(id);
      if (
        behavior?.phase !== 'pure' ||
        trivialPureValue(behavior) ||
        !summary ||
        ![...summary.reads].some((r) => pending.has(r))
      )
        return;
      selected.add(id);
      summary.calls.forEach(visit);
      ordered.push(behavior);
    };
    facts.calls.forEach(visit);
    if (!ordered.length) return () => {};
    const functions = new Map<string, string>(
      ordered.map((behavior) => [
        behavior.binding.id,
        env.names.take(`read_${behavior.binding.name}`),
      ])
    );
    const usedFunctions = new Set<string>();
    env.functions = functions;
    env.usedFunctions = usedFunctions;
    const insertAt = env.out.length;
    return () => {
      const loweredHelpers = new Map<string, Stmt>();
      for (
        let work = [...usedFunctions].filter((id) => !loweredHelpers.has(id));
        work.length;
        work = [...usedFunctions].filter((id) => !loweredHelpers.has(id))
      ) {
        for (const id of work) {
          const behavior = byId.get(id)!;
          const helperNames = env.names.scope();
          const helperEnv: Env = {
            locals: new Map(),
            promoted: new Set(),
            cases: new Map(),
            names: helperNames,
            labels: new Map(),
            slots: new Map(),
            pending,
            functions,
            usedFunctions,
            out: [],
          };
          const params: Param[] = behavior.params.map((p) => {
            const local = helperNames.take(p.name);
            helperEnv.locals.set(p.id, name(local));
            localTypes.set(p.id, p.type);
            return { name: local, type: type(p.type) };
          });
          flow(behavior.body, helperEnv, behavior);
          loweredHelpers.set(id, {
            kind: 'fn',
            ret: type(behavior.binding.type),
            name: functions.get(id)!,
            params,
            body: helperEnv.out,
          });
        }
      }
      const stmts = ordered
        .map((b) => loweredHelpers.get(b.binding.id))
        .filter((s): s is Stmt => s !== undefined);
      if (stmts.length) env.out.splice(insertAt, 0, ...stmts);
    };
  };

  /** A union match: one switch case per subclass, which Dart promotes a local subject to. */
  const union = (
    s: Extract<IrStmt, { kind: 'match' }>,
    ctx: Env,
    arm: (stmts: readonly IrStmt[], env: Env) => boolean,
    facts: BehaviorFacts
  ): boolean => {
    const t = typeOf(s.value, ctx)!;
    const dt = dataOf(t) as Extract<DataType, { kind: 'tagged' }>;
    let subject = expr(s.value, ctx);
    if (s.value.kind !== 'ref') {
      const local = ctx.names.take('matched');
      ctx.out.push({ kind: 'final', name: local, init: subject });
      subject = name(local);
    }
    let done = true;
    const cases = dt.cases.map((c) => {
      const selected = s.cases.find((x) => x.tag === c.tag);
      const inner = fork(ctx, []);
      if (s.value.kind === 'ref') inner.cases.set(s.value.id, c.tag);
      const b = selected?.binding;
      if (b && facts.usedLocals.has(b.id)) {
        const local = ctx.names.take(b.name);
        inner.locals.set(b.id, name(local));
        localTypes.set(b.id, b.type);
        // Bound to the promoted subject, the local has the case's type.
        if (b.type !== c.payload) inner.cases.set(b.id, c.tag);
        inner.out.push({
          kind: 'final',
          name: local,
          init: b.type === c.payload ? member(subject, data.payload(t)) : subject,
        });
      }
      const ends = arm(selected?.body ?? [], inner);
      if (!ends) done = false;
      // An empty case would fall through to the next one.
      if (!inner.out.length) inner.out.push({ kind: 'break' });
      return { type: data.variant(t, c.tag), body: inner.out };
    });
    ctx.out.push({ kind: 'switch', subject, cases });
    return done;
  };

  const locals = () =>
    new NameAllocator([...LOCAL_RESERVED, ...CLASS_RESERVED, ...reserved, ...memberName.values()]);
  const method = (fn: Behavior, mode: 'pure' | 'action'): Member => {
    const facts = info.behaviors.get(fn.binding.id)!;
    const names = locals();
    const env: Env = {
      locals: new Map(),
      promoted: new Set(),
      cases: new Map(),
      names,
      labels: new Map(),
      slots: new Map(),
      out: [],
    };
    const params: Param[] = fn.params.map((p) => {
      const local = names.take(p.name);
      env.locals.set(p.id, name(local));
      localTypes.set(p.id, p.type);
      return { name: local, type: type(p.type) };
    });
    const valueType = type(fn.binding.type);
    let ret = valueType;
    if (mode === 'action') {
      ret = host.completedType(valueType);
      if (!host.dispatch) env.action = valueType;
    }
    const finishStaged =
      mode === 'action' && facts.execution.stageWrites ? enterStaged(facts, env) : undefined;
    if (!flow(fn.body, env, fn) && mode === 'action' && env.action)
      env.out.push({ kind: 'return', value: host.completed(env.action, { kind: 'null' }) });
    finishStaged?.();
    const bodyStmts: Stmt[] =
      mode === 'action' && host.dispatch
        ? [{ kind: 'return', value: host.dispatch(valueType, env.out) }]
        : env.out;
    return { kind: 'method', ret, name: methodName(fn.binding.id), params, body: bodyStmts };
  };

  const actionMethods = new Map<string, Member>();
  const actions = body.actions.map((a): DartAction => {
    const fn = byId.get(a.fn)!;
    const m = method(fn, 'action') as Extract<Member, { kind: 'method' }>;
    actionMethods.set(a.fn, m);
    return { name: a.name, member: m.name, params: m.params!, ret: m.ret! };
  });

  return {
    body,
    info,
    actions,
    data,
    entry: (fn) => {
      if (!actionMethods.has(fn)) requested.add(fn);
      return name(methodName(fn));
    },
    get casts() {
      return casts;
    },
    type,
    sameHelper,
    literal,
    value: (fn, receiver) => {
      self = receiver;
      try {
        return invoke(fn, []);
      } finally {
        self = undefined;
      }
    },
    actionCall,
    fieldName: (id) => memberName.get(id)!,
    memberNames: () => [...memberName.values()],
    fields: () =>
      body.fields
        .filter((f) => read.has(f.binding.id))
        .map((f) => ({
          id: f.binding.id,
          name: memberName.get(f.binding.id)!,
          type: type(f.binding.type),
          written: info.writtenFields.has(f.binding.id),
          init: invoke(f.init, []),
        })),
    contexts: () =>
      body.consumes.map((c) => ({
        id: c.binding.id,
        key: c.key,
        name: c.binding.name,
        member: memberName.get(c.binding.id)!,
        type: type(c.binding.type),
        read: readContexts.has(c.binding.id),
      })),
    methods: () => {
      const out = new Map<string, Member>(actionMethods);
      for (
        let pending = [...requested].filter((id) => !out.has(id));
        pending.length;
        pending = [...requested].filter((id) => !out.has(id))
      )
        for (const id of pending) {
          const fn = byId.get(id)!;
          out.set(id, method(fn, fn.phase === 'action' ? 'action' : 'pure'));
        }
      const order = (id: string) => body.behaviors.indexOf(byId.get(id)!);
      return [...out.keys()].sort((a, b) => order(a) - order(b)).map((id) => out.get(id)!);
    },
  };
}
