/**
 * Native Dart lowering of one unscoped component body: no context, children, tasks, observers
 * or capabilities, no input event but a plain press commit or element activation, and no
 * committed effect but a signal. Entries commit directly or through staged writes; a serialized
 * body (middle-end fact) runs every entry behind one `ProtoActionDispatcher`, which delivers its
 * committed signals. Behaviors become private methods of the host's state object; storage is
 * read in place; data types become value classes (`dart-data.ts`). A host binds the lowered
 * pieces to its framework.
 */
import {
  bitsToNumber,
  capabilityOf,
  componentBodies,
  type CommitEffect,
  lookupDataType,
  viewNodes,
  type Behavior,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type Expr as IrExpr,
  type LiteralValue,
  type Stmt as IrStmt,
  type ValueType,
} from '../ir.ts';
import {
  affectedObservers,
  liveStorage,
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
const LEAF = /^(lit|ref|prop|state|capture|prepared)$/;
/** Capability operations an expression may read here. */
const OPERATIONS = new Set(['text.contains', 'clock.now']);
const ADMITTED_CAPABILITIES = new Set([
  'accessible',
  'boundary',
  'focus',
  'focusScope',
  'image-view',
  'overlay',
  'preferences',
  'presence',
  'scroll',
  'style-rule',
  'text-control',
]);
const LOCAL_PRESS_EVENTS = new Set(['press.commit', 'press.start', 'press.end', 'press.cancel']);
const POINTER_EVENTS = new Set([
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
  'pointer.enter',
  'pointer.leave',
]);
const GLOBAL_POINTER_EVENTS = new Set([
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
]);
const KEY_EVENTS = new Set(['key.down', 'key.up']);

/** Whether a unit is inside the native Dart cohort; decided from structure and facts only. */
export function supportsDartModule(unit: LoweredUnit): boolean {
  const ir = unit.ir;
  if (
    ir.families?.length ||
    // A unit context key has no Dart value type for provideValue / ProtoContextSource.
    ir.keys.some((k) => k.binding.type === 'unit') ||
    !ir.types.every((t) => dataAdmitted(ir.types, t))
  )
    return false;
  return componentBodies(ir).every((body) => {
    const info = unit.bodies.get(body.id)!;
    const paramCountOf = (id: string) =>
      body.behaviors.find((fn) => fn.binding.id === id)?.params.length ?? 0;
    const paramsOf = (id: string) => paramCountOf(id) > 0;
    const connectionAdmitted = (c: NonNullable<ComponentBody['connections']>[number]): boolean => {
      if (c.response) return false;
      if (c.scope) {
        if (c.scope !== 'global' || !GLOBAL_POINTER_EVENTS.has(c.event)) return false;
        return paramCountOf(c.fn) === (c.payload ? 1 : 0);
      }
      if (LOCAL_PRESS_EVENTS.has(c.event) || KEY_EVENTS.has(c.event)) {
        return !c.payload && !paramsOf(c.fn);
      }
      if (POINTER_EVENTS.has(c.event)) {
        return paramCountOf(c.fn) === (c.payload ? 1 : 0);
      }
      return false;
    };
    const hasNativeControl = Boolean(
      capabilityOf(body.capabilities, 'text-control') ||
      capabilityOf(body.capabilities, 'image-view')
    );
    if (
      body.tasks.length ||
      body.connections?.some((c) => !connectionAdmitted(c)) ||
      body.capabilities.some((c) => !ADMITTED_CAPABILITIES.has(c.kind))
    )
      return false;
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'text' || node.kind === 'slot' || node.kind === 'child') continue;
      if (
        node.kind !== 'element' ||
        (node.tag === 'native-control' && !hasNativeControl) ||
        node.tabIndex
      )
        return false;
      if (node.activate && paramsOf(node.activate)) return false;
    }
    return body.behaviors.every((fn) => {
      const facts = info.behaviors.get(fn.binding.id);
      if (!facts) return true;
      if (![...facts.capOps].every((op) => OPERATIONS.has(op) || op.startsWith('preferences.')))
        return false;
      if (fn.phase === 'pure' || fn.phase === 'init') return true;
      // Every capability operation of an entry is an expression site, never a capability
      // statement, so a committed effect is a signal: tasks neither start nor cancel.
      const sites = new Set(facts.capOpSites.map((site) => `${site.cap}.${site.op}`));
      return (
        [...facts.capOps].every((op) => sites.has(op)) &&
        fn.phase === 'action' &&
        facts.execution.resolved &&
        !facts.starts.size &&
        !facts.cancels.size &&
        // A list argument would need a snapshot of the caller's list.
        fn.params.every((p) => p.type !== 'tokens')
      );
    });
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
  // A field two cases carry is read through a switch expression, which this lowering lacks.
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
  /** Private dispatcher member chosen by the host for serialized entries. */
  dispatcher?: string;
  /** Whether this body needs a native publication dispatcher at all. */
  serialize?: boolean;
  /** Whether staged locals use the transactional names reserved by the Flutter feature slice. */
  transactional?: boolean;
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
  /** Whether the state object is still alive, read by the dispatcher of a serialized body. */
  alive(): Expr;
  /** Delivery of a signal to its listener; `value` is absent for a unit signal. */
  signal(id: string, value?: Expr): Expr;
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
  readonly data: DartData;
  /** Whether a payload read casts a union the IR did not narrow. */
  readonly casts: boolean;
  /** The dispatcher a serialized body's entries run behind: its member, type and value. */
  readonly queue?: { name: string; type: Type; init: Expr };
  type(t: ValueType, generic?: boolean): Type;
  /** Support comparator for nominal context equality on `t`. */
  sameHelper(t: ValueType): string;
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

interface Env {
  locals: Map<string, Expr>;
  /** Staged fields of the entry being lowered: their pending locals. */
  staged: ReadonlyMap<string, string>;
  /** Written fields the entry neither reads nor publishes; their writes are only evaluated. */
  discarded: ReadonlySet<string>;
  /** Local functions standing in for helpers that read a staged field. */
  helpers: Map<string, string>;
  /** Effect slots declared so far: their local, when something reads it, and operand types. */
  slots: Map<string, { name?: string; operands: readonly ValueType[] }>;
  /** Operand locals of the guarded effect being delivered. */
  prepared: Map<string, readonly string[]>;
  /** Locals Dart has already promoted to non-null. */
  promoted: Set<string>;
  /** Union locals a switch case has promoted to the case's subclass. */
  cases: Map<string, string>;
  names: NameAllocator;
  labels: Map<string, string>;
  out: Stmt[];
  action?: Type;
  /** Inside a dispatcher run, which returns the entry's plain value. */
  queued?: boolean;
}

/** Shared Dart data-type registry for one compiled library. */
export function createDartData(
  ir: ComponentIR,
  reserved: Iterable<string>,
  support: (name: string) => string
): DartData {
  return new DartData(
    ir,
    ir.name,
    reserved,
    (t) => {
      if (t === 'unit') return { name: 'void' };
      if (t === 'tokens') return { name: 'List', args: [{ name: 'String' }] };
      if (t === 'bool') return { name: 'bool' };
      if (t === 'number') return { name: 'double' };
      return { name: 'String' };
    },
    support
  );
}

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
  const isTokens = (t: ValueType | undefined) => t === 'tokens';
  const isPresence = (t: ValueType | undefined) => !!t && dataOf(t)?.kind === 'presence';
  const sameHelper = (t: ValueType): string => data.same(t);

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
  for (const fn of body.behaviors)
    if (!trivialPureValue(fn)) memberName.set(fn.binding.id, `_${members.take(fn.binding.name)}`);
  const methodName = (id: string) => memberName.get(id)!;
  const readContexts = new Set<string>();
  /** The state object as an outside reader reaches it; undefined inside it. */
  let self: Expr | undefined;
  const on = (m: string) => (self ? member(self, m) : name(m));
  /** Storage as `env` reads it: a staged field reads its pending local. */
  const storage = (kind: string, id: string, env: Env | undefined): Expr => {
    if (kind === 'prop') return host.prop(body.props.find((p) => p.id === id)!.name, self);
    const pending = env?.staged.get(id);
    return pending ? name(pending) : on(memberName.get(id)!);
  };

  const requested = new Set<string>();
  const actionIds = new Set<string>();
  const invoke = (id: string, args: Expr[], env: Env | undefined): Expr => {
    const leaf = args.length ? undefined : trivialPureValue(byId.get(id));
    if (leaf) return expr(leaf, env);
    const local = env?.helpers.get(id);
    if (local) return call(name(local), args);
    requested.add(id);
    return call(on(methodName(id)), args);
  };
  const actionCall = (id: string): Expr => {
    actionIds.add(id);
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
        return env ? localTypes.get(e.id) : undefined;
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

  const emitCommit = (s: Extract<IrStmt, { kind: 'commit' }>, ctx: Env): void => {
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
    for (const effect of s.effects) ctx.out.push(deliver(effect, ctx));
  };

  const expr = (e: IrExpr, env: Env | undefined): Expr => {
    const sub = (x: IrExpr) => expr(x, env);
    switch (e.kind) {
      case 'lit':
        return literal(e.value);
      case 'ref':
        return env!.locals.get(e.id)!;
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
      case 'record':
        return call(
          name(type(e.type).name),
          e.fields.map((f) => ({ kind: 'named', name: f.name, value: sub(f.value) }))
        );
      case 'tagged':
        if (dataOf(e.type)?.kind === 'tagged')
          return call(name(data.variant(e.type, e.tag).name), [sub(e.payload)]);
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
        if (e.cap === 'clock' && e.op === 'now') return call(name(host.support('protoNow')));
        if (e.cap === 'text' && e.op === 'contains')
          return call(member(sub(e.args[0]!), 'contains'), [sub(e.args[1]!)]);
        if (e.cap === 'preferences')
          return call(name(host.support('protoPreference')), [
            name('context'),
            { kind: 'string', value: e.op },
          ]);
        throw new Error(`${e.cap}.${e.op} is not admitted to Dart lowering`);
      case 'prepared': {
        const operand = env?.prepared.get(e.slot)?.[e.index];
        if (!operand)
          throw new Error('a prepared operand reached Dart lowering outside its effect');
        return name(operand);
      }
      case 'context':
        throw new Error(`${e.kind} expressions are not admitted to Dart lowering`);
    }
  };

  const fork = (env: Env, out: Stmt[], extra: Partial<Env> = {}): Env => ({
    ...env,
    locals: new Map(env.locals),
    promoted: new Set(env.promoted),
    cases: new Map(env.cases),
    helpers: new Map(env.helpers),
    slots: new Map(env.slots),
    prepared: new Map(env.prepared),
    out,
    ...extra,
  });

  const flow = (stmts: readonly IrStmt[], env: Env, fn: Behavior): boolean => {
    const facts = info.behaviors.get(fn.binding.id)!;
    const usedLocals = liveLocals.get(fn.binding.id) ?? facts.usedLocals;
    return emitFlow<Env, never>(stmts, env, {
      leaf: (s, ctx) => {
        if (s.kind === 'let') {
          const value = expr(s.value, ctx);
          if (!usedLocals.has(s.binding.id)) {
            if (!LEAF.test(s.value.kind)) ctx.out.push({ kind: 'expr', expr: value });
            return;
          }
          const local = ctx.names.take(s.binding.name);
          ctx.locals.set(s.binding.id, name(local));
          localTypes.set(s.binding.id, s.binding.type);
          ctx.out.push({ kind: 'final', name: local, init: value });
        } else if (s.kind === 'exit') {
          ctx.out.push({ kind: 'break', label: ctx.labels.get(s.label)! });
        } else if (s.kind === 'set') {
          const value = expr(s.value, ctx);
          if (ctx.discarded.has(s.target) || !liveFields.has(s.target)) {
            if (!LEAF.test(s.value.kind)) ctx.out.push({ kind: 'expr', expr: value });
            return;
          }
          const target = ctx.staged.get(s.target) ?? memberName.get(s.target)!;
          ctx.out.push({ kind: 'expr', expr: bin('=', name(target), value) });
        } else if (s.kind === 'effect-slot') {
          if (!usedLocals.has(s.id)) {
            ctx.slots.set(s.id, { operands: s.operands });
            return;
          }
          const local = ctx.names.take(s.name);
          ctx.slots.set(s.id, { name: local, operands: s.operands });
          ctx.out.push({
            kind: 'var',
            name: local,
            type: { name: '', fields: s.operands.map((t) => type(t)), nullable: true },
          });
        } else if (s.kind === 'prepare') {
          const slot = ctx.slots.get(s.slot);
          if (!slot) throw new Error('a prepared effect reached Dart lowering without its slot');
          const values = s.values.map((v) => expr(v, ctx));
          if (slot.name)
            ctx.out.push({
              kind: 'expr',
              expr: bin('=', name(slot.name), { kind: 'record', items: values }),
            });
          else
            s.values.forEach((v, i) => {
              if (!LEAF.test(v.kind)) ctx.out.push({ kind: 'expr', expr: values[i]! });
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
            value:
              ctx.action && !ctx.queued
                ? host.completed(ctx.action, value ?? { kind: 'null' })
                : value,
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
        if (s.mode !== 'presence') return union(s, ctx, arm, usedLocals);
        // Presence match: `if (v case final x?)` binds the present value.
        const present = s.cases.find((c) => c.tag === 'present');
        const absent = s.cases.find((c) => c.tag === 'omitted');
        const subject = expr(s.value, ctx);
        const bound = present?.binding && usedLocals.has(present.binding.id);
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

  /** A union match: one switch case per subclass, which Dart promotes a local subject to. */
  const union = (
    s: Extract<IrStmt, { kind: 'match' }>,
    ctx: Env,
    arm: (stmts: readonly IrStmt[], env: Env) => boolean,
    usedLocals: ReadonlySet<string>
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
      if (b && usedLocals.has(b.id)) {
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

  const queue = queueName
    ? {
        name: queueName,
        type: { name: host.support('ProtoActionDispatcher') },
        init: call(name('ProtoActionDispatcher'), [{ kind: 'arrow', value: host.alive() }]),
      }
    : undefined;
  /** One committed signal through the dispatcher; a guarded one only when its slot was filled. */
  const deliver = (effect: CommitEffect, ctx: Env): Stmt => {
    if (effect.kind !== 'emit')
      throw new Error(`${effect.effect} committed effects are not admitted to Dart lowering`);
    const signal = body.signals.find((x) => x.id === effect.target)!;
    const send = (env: Env): Stmt =>
      host.emit(signal.name, signal.type === 'unit' ? undefined : expr(effect.value, env));
    if (!effect.guard) return send(ctx);
    const slot = ctx.slots.get(effect.guard);
    if (!slot?.name) throw new Error('a guarded effect reached Dart lowering without its slot');
    const operands = slot.operands.map(() => ctx.names.take('prepared'));
    const inner = fork(ctx, []);
    inner.prepared.set(effect.guard, operands);
    return { kind: 'if', cond: name(slot.name), destructure: operands, then: [send(inner)] };
  };

  const locals = () =>
    new NameAllocator([...LOCAL_RESERVED, ...CLASS_RESERVED, ...reserved, ...memberName.values()]);
  const emptyEnv = (names: NameAllocator): Env => ({
    locals: new Map(),
    staged: new Map(),
    discarded: new Set(),
    helpers: new Map(),
    slots: new Map(),
    prepared: new Map(),
    promoted: new Set(),
    cases: new Map(),
    names,
    labels: new Map(),
    out: [],
  });
  const bindParams = (fn: Behavior, env: Env): Param[] =>
    fn.params.map((p) => {
      const local = env.names.take(p.name);
      env.locals.set(p.id, name(local));
      localTypes.set(p.id, p.type);
      return { name: local, type: type(p.type) };
    });
  /** Pending locals of a staged entry, then local functions for the helpers that read them. */
  const stage = (facts: BehaviorFacts, env: Env) => {
    const staged = new Map<string, string>();
    const discarded = new Set<string>();
    for (const id of facts.writes) {
      if (!liveFields.has(id) || (!facts.reads.has(id) && !facts.publishedFields.has(id))) {
        discarded.add(id);
        continue;
      }
      const field = body.fields.find((f) => f.binding.id === id)!;
      const local = env.names.take(
        host.transactional ? `pending_${field.binding.name}` : field.binding.name
      );
      staged.set(id, local);
      env.out.push({ kind: 'var', name: local, init: name(memberName.get(id)!) });
    }
    env.staged = staged;
    env.discarded = discarded;
    // Callees first: a local function is visible only after its declaration.
    const seen = new Set<string>();
    const visit = (id: string) => {
      const fn = byId.get(id);
      const callee = info.behaviors.get(id);
      if (
        seen.has(id) ||
        fn?.phase !== 'pure' ||
        !callee ||
        trivialPureValue(fn) ||
        ![...callee.reads].some((r) => staged.has(r))
      )
        return;
      seen.add(id);
      callee.calls.forEach(visit);
      const inner = fork(env, []);
      delete inner.action;
      delete inner.queued;
      const params = bindParams(fn, inner);
      flow(fn.body, inner, fn);
      const local = env.names.take(
        host.transactional ? `read_${fn.binding.name}` : fn.binding.name
      );
      env.out.push({
        kind: 'function',
        ret: type(fn.binding.type),
        name: local,
        params,
        body: inner.out,
      });
      env.helpers.set(id, local);
    };
    facts.calls.forEach(visit);
  };
  const method = (fn: Behavior, mode: 'pure' | 'action'): Member => {
    const env = emptyEnv(locals());
    const params = bindParams(fn, env);
    const facts = info.behaviors.get(fn.binding.id)!;
    let ret = type(fn.binding.type);
    if (mode === 'action') {
      env.action = ret;
      env.queued = !!queue;
      if (!queue) ret = host.completedType(ret);
    }
    if (facts.execution.stageWrites) stage(facts, env);
    if (!flow(fn.body, env, fn) && mode === 'action' && !queue)
      env.out.push({ kind: 'return', value: host.completed(env.action!, { kind: 'null' }) });
    if (mode !== 'action' || !queue)
      return { kind: 'method', ret, name: methodName(fn.binding.id), params, body: env.out };
    // A serialized entry runs now, or after the publication in progress when it re-enters.
    const run: Expr = {
      kind: 'call',
      fn: member(name(queue.name), 'run'),
      types: [ret],
      args: [{ kind: 'closure', body: env.out }],
    };
    return {
      kind: 'method',
      ret: host.completedType(ret),
      name: methodName(fn.binding.id),
      params,
      body: [{ kind: 'return', value: run }],
    };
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
    value: (fn, receiver) => {
      self = receiver;
      try {
        return invoke(fn, [], undefined);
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
      body.consumes.map((c) => ({
        id: c.binding.id,
        key: c.key,
        name: c.binding.name,
        member: memberName.get(c.binding.id)!,
        type: type(c.binding.type),
        read: readContexts.has(c.binding.id),
      })),
    methods: () => {
      const out = new Map<string, Member>();
      for (
        let pending = [...requested].filter((id) => !actionMethods.has(id));
        pending.length;
        pending = [...requested].filter((id) => !out.has(id) && !actionMethods.has(id))
      )
        for (const id of pending)
          out.set(id, method(byId.get(id)!, actionIds.has(id) ? 'action' : 'pure'));
      const order = (id: string) => body.behaviors.indexOf(byId.get(id)!);
      return [...out.keys(), ...actionMethods.keys()]
        .sort((a, b) => order(a) - order(b))
        .map((id) => out.get(id) ?? actionMethods.get(id)!);
    },
  };
}
