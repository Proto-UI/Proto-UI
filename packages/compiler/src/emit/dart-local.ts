/**
 * Native Dart lowering of one unscoped component body: no context, children, tasks, observers
 * or capabilities, no input event but a plain press commit or element activation, and no
 * committed effect but a signal. Entries commit directly or through staged writes; a serialized
 * body (middle-end fact) runs every entry behind one `ProtoActionDispatcher`, which delivers its
 * committed signals. Behaviors become private methods of the host's state object; storage is
 * read in place; data types become value classes (`dart-data.ts`). A host binds the lowered
 * pieces to its framework.
 */
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import {
  bitsToNumber,
  capabilityOf,
  componentBodies,
  type CommitEffect,
  lookupDataType,
  trivialPureValue,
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
  type BehaviorFacts,
  type BodyAnalysis,
  type LoweredUnit,
  type TaskPlan,
} from '../middle.ts';
import { NameAllocator } from './names.ts';
import type { Arg, Expr, Member, Param, Stmt, Type } from './dart-ast.ts';
import { DartData, type DartTypeSource } from './dart-data.ts';
import { CLASS_RESERVED, dartMemberName, LOCAL_RESERVED } from './dart-names.ts';
import { emitFlow } from './flow.ts';

const SCALARS = new Set<ValueType>(['bool', 'number', 'text']);
/** Capability operations an expression may read here. */
const OPERATIONS = new Set([
  'text.contains',
  'text.fromNumber',
  'clock.now',
  'anatomy.partsOf',
  'anatomy.length',
  'anatomy.at',
  'anatomy.get',
  'anatomy.where',
  'anatomy.indexOfState',
  'anatomy.indexOfSelf',
]);
/** Capability operations a commit may deliver here. */
const EFFECTS = new Set([
  'anatomy.call',
  'anatomy.focusSelf',
  'focusRoving.focusFirst',
  'focusRoving.focusLast',
  'focusRoving.focusNext',
  'focusRoving.focusPrev',
  'focusRoving.focusSelected',
]);
export const supportsDartOperation = (cap: string, op: string): boolean =>
  OPERATIONS.has(`${cap}.${op}`) || cap === 'preferences';
export const supportsDartEffect = (cap: string | undefined, op: string | undefined): boolean =>
  EFFECTS.has(`${cap}.${op}`);
const ADMITTED_CAPABILITIES = new Set([
  'accessible',
  'anatomy',
  'boundary',
  'control-label',
  'focus',
  'focusEntry',
  'focusRoving',
  'focusScope',
  'image-view',
  'overlay',
  'preferences',
  'presence',
  'scroll',
  'style-rule',
  'text-control',
  'trigger',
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
const KEY_EVENTS = new Set(['key.down', 'key.up']);
export const FLUTTER_GLOBAL_EVENTS: ReadonlySet<string> = new Set([
  'pointer.down',
  'pointer.move',
  'pointer.up',
  'pointer.cancel',
  ...KEY_EVENTS,
]);

/** Whether a unit is inside the native Dart cohort; decided from structure and facts only. */
export function supportsDartModule(unit: LoweredUnit): boolean {
  const ir = unit.ir;
  if (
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
      if (c.scope && !FLUTTER_GLOBAL_EVENTS.has(c.event)) return false;
      if (KEY_EVENTS.has(c.event))
        return (!c.response || Boolean(c.scope)) && paramCountOf(c.fn) <= (c.payload ? 1 : 0);
      if (c.response) return false;
      if (LOCAL_PRESS_EVENTS.has(c.event)) return !c.payload && !paramsOf(c.fn);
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
      body.connections?.some((c) => !connectionAdmitted(c)) ||
      body.capabilities.some((c) => !ADMITTED_CAPABILITIES.has(c.kind))
    )
      return false;
    for (const node of viewNodes(body.view)) {
      if (node.kind !== 'element') continue;
      if ((node.tag === 'native-control' && !hasNativeControl) || node.tabIndex) return false;
      if (node.activate && paramsOf(node.activate)) return false;
    }
    return body.behaviors.every((fn) => {
      const facts = info.behaviors.get(fn.binding.id);
      if (!facts) return true;
      // `anatomy:<family>` names a family some operation reads; the operation itself is listed too.
      const operations = [...facts.capOps].filter((op) => !op.startsWith('anatomy:'));
      if (
        !operations.every(
          (op) => OPERATIONS.has(op) || EFFECTS.has(op) || op.startsWith('preferences.')
        )
      )
        return false;
      if (fn.phase === 'pure' || fn.phase === 'init') return true;
      // Every other capability operation of an entry is an expression site.
      const sites = new Set(facts.capOpSites.map((site) => `${site.cap}.${site.op}`));
      return (
        operations.every((op) => sites.has(op) || EFFECTS.has(op)) &&
        (fn.phase === 'action' || (fn.phase === 'task' && Boolean(facts.task))) &&
        facts.execution.resolved
      );
    });
  });
}

/** Value classes hold scalars, literals, string lists, other value classes and their presence;
 * a nested presence has no Dart spelling. Parts are only read where they are looked up. */
function dataAdmitted(types: readonly DataType[], dt: DataType): boolean {
  const value = (t: ValueType, optional = true): boolean => {
    if (SCALARS.has(t) || t === 'tokens') return true;
    const inner = lookupDataType(types, t);
    if (!inner || inner.kind === 'part' || inner.kind === 'parts') return false;
    if (inner.kind === 'text-list' || inner.kind === 'number-list') return true;
    return inner.kind !== 'presence' || (optional && value(inner.value, false));
  };
  if (/^(text-literal|text-list|number-list|part|parts)$/.test(dt.kind)) return true;
  if (dt.kind === 'presence') return value(dt.value, false);
  if (dt.kind === 'record') return dt.fields.every((f) => value(f.type));
  if (dt.kind === 'tagged') {
    return dt.cases.every((c) => value(c.payload));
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
  /** The roving group this body owns. */
  roving?(): Expr;
  /** Result type and value of a completed action. */
  completedType(type: Type): Type;
  completed(type: Type, value: Expr): Expr;
  /** Wrap an action body in the host's dispatcher when transactional serialization is active. */
  dispatch?(ret: Type, body: Stmt[]): Expr;
  /** Deliver one committed signal effect inside an active transaction. */
  emit(signal: string, value?: Expr): Stmt;
  /** Schedule an arbitrary committed effect (e.g. task start/cancel) inside an active transaction. */
  scheduleEffect?(callExpr: Expr): Stmt;
  /** Flush a task commit checkpoint through the host dispatcher. */
  checkpoint?(): Stmt;
  /** Private `OwnedTaskGroup` field name for a task behavior ID. */
  taskGroup?(fnId: string): string;
  /** Expression referencing a bound Dart extern by extern binding ID. */
  extern?(id: string): Expr;
  /** Update a cached input-observer baseline after a state commit, if tracked by the host. */
  observerBaseline?(watched: string, value: Expr): Stmt | undefined;
  /** The parts of an anatomy family this body joined, and the object it joined them as. */
  family?(id: string): Expr;
  /** The member that holds a role, or the role this body joined as. */
  role?(family: string, role?: string): string;
  self?(family: string): Expr;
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
  optional: boolean;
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
  numberInvalid(val: Expr, spec: NumberConstraints): Expr;
  numberListInvalid(list: Expr, spec: NumberListConstraints): Expr;
  /** A behavior's current value: a nullary leaf inlined, else a call of its method; read
   * through `self` when given, from inside the state object otherwise. */
  value(fn: string, self?: Expr, args?: Expr[]): Expr;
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
const call = (fn: Expr, args: Arg[] = [], types?: Type[]): Expr => ({
  kind: 'call',
  fn,
  args,
  ...(types?.length ? { types } : {}),
});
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
  /** Staged boolean fields currently holding a known constant literal. */
  knownBools: Map<string, boolean>;
  names: NameAllocator;
  labels: Map<string, string>;
  out: Stmt[];
  action?: Type;
  /** Inside a dispatcher run, which returns the entry's plain value. */
  queued?: boolean;
  /** Active owned-task invocation when lowering a task behavior body. */
  task?: { invocation: string; facts: BehaviorFacts; plan: TaskPlan };
}

/** Shared Dart data-type registry for one compiled library. */
export function createDartData(
  ir: Pick<ComponentIR, 'types' | 'name'>,
  reserved: Iterable<string>,
  support: (name: string) => string,
  foreign?: DartTypeSource,
  root = ir.name
): DartData {
  return new DartData(
    ir,
    root,
    reserved,
    (t) => {
      if (t === 'unit') return { name: 'void' };
      if (t === 'tokens') return { name: 'List', args: [{ name: 'String' }] };
      if (t === 'bool') return { name: 'bool' };
      if (t === 'number') return { name: 'double' };
      return { name: 'String' };
    },
    support,
    foreign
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
  const isTokens = (t: ValueType | undefined) => data.listKind(t) !== null;
  const isPresence = (t: ValueType | undefined) => !!t && dataOf(t)?.kind === 'presence';
  const sameHelper = (t: ValueType): string => data.same(t);
  const snapshotListExpr = (value: Expr, t: ValueType): Expr => {
    const copy = call(
      member({ kind: 'name', name: 'List', types: [data.listElementType(t)] }, 'unmodifiable'),
      [value]
    );
    return data.listKind(t) === 'opt'
      ? {
          kind: 'cond',
          test: bin('==', value, { kind: 'null' }),
          then: { kind: 'null' },
          else: copy,
        }
      : copy;
  };

  const strings = (values: readonly string[]): Expr => ({
    kind: 'list',
    const: true,
    type: { name: 'String' },
    items: values.map((value) => ({ kind: 'string', value })),
  });
  const dartNumber = (v: number): Expr =>
    v < 0 && Number.isFinite(v)
      ? { kind: 'unary', op: '-', expr: { kind: 'double', value: -v } }
      : { kind: 'double', value: v };
  const literal = (lit: LiteralValue): Expr => {
    if (lit.kind === 'unit') return { kind: 'null' };
    if (lit.kind === 'bool') return { kind: 'bool', value: lit.value };
    if (lit.kind === 'text') return { kind: 'string', value: lit.value };
    if (lit.kind === 'tokens' || lit.kind === 'texts') return strings(lit.values);
    if (lit.kind === 'numbers')
      return {
        kind: 'list',
        const: true,
        type: { name: 'double' },
        items: lit.values.map((bits) => dartNumber(bitsToNumber(bits))),
      };
    return dartNumber(bitsToNumber(lit.bits));
  };

  const dartNumberInvalid = (val: Expr, spec: NumberConstraints): Expr => {
    const checks: Expr[] = [{ kind: 'unary', op: '!', expr: member(val, 'isFinite') }];
    if (spec.integer) {
      checks.push(bin('!=', val, call(member(val, 'truncateToDouble'), [])));
    }
    if (spec.min !== undefined) {
      checks.push(bin('<', val, dartNumber(spec.min)));
    }
    if (spec.max !== undefined) {
      checks.push(bin('>', val, dartNumber(spec.max)));
    }
    if (spec.step !== undefined) {
      const base = spec.stepBase ?? spec.min ?? 0;
      checks.push(
        call(name(host.support('protoStepInvalid')), [val, dartNumber(base), dartNumber(spec.step)])
      );
    }
    return checks.slice(1).reduce((left, right) => bin('||', left, right), checks[0]!);
  };

  const dartNumberListInvalid = (list: Expr, spec: NumberListConstraints): Expr => {
    const checks: Expr[] = [];
    if (spec.minLength !== undefined) {
      checks.push(bin('<', member(list, 'length'), { kind: 'int', value: spec.minLength }));
    }
    if (spec.maxLength !== undefined) {
      checks.push(bin('>', member(list, 'length'), { kind: 'int', value: spec.maxLength }));
    }
    checks.push(
      call(member(list, 'any'), [
        {
          kind: 'closure',
          params: [{ name: 'item' }],
          body: [{ kind: 'return', value: dartNumberInvalid(name('item'), spec) }],
        },
      ])
    );
    if (spec.sorted === 'asc' || spec.sorted === 'desc') {
      checks.push(
        call(
          member(
            call(member({ kind: 'name', name: 'Iterable', types: [{ name: 'int' }] }, 'generate'), [
              {
                kind: 'cond',
                test: bin('>', member(list, 'length'), { kind: 'int', value: 1 }),
                then: bin('-', member(list, 'length'), { kind: 'int', value: 1 }),
                else: { kind: 'int', value: 0 },
              },
            ]),
            'any'
          ),
          [
            {
              kind: 'closure',
              params: [{ name: 'i' }],
              body: [
                {
                  kind: 'return',
                  value: bin(
                    spec.sorted === 'asc' ? '>' : '<',
                    call(member(list, 'elementAt'), [name('i')]),
                    call(member(list, 'elementAt'), [
                      bin('+', name('i'), { kind: 'int', value: 1 }),
                    ])
                  ),
                },
              ],
            },
          ]
        )
      );
    }
    if (spec.unique) {
      checks.push(
        call(
          member(
            call(member({ kind: 'name', name: 'Iterable', types: [{ name: 'int' }] }, 'generate'), [
              member(list, 'length'),
            ]),
            'any'
          ),
          [
            {
              kind: 'closure',
              params: [{ name: 'i' }],
              body: [
                {
                  kind: 'return',
                  value: call(
                    member(
                      call(member(list, 'skip'), [bin('+', name('i'), { kind: 'int', value: 1 })]),
                      'any'
                    ),
                    [
                      {
                        kind: 'closure',
                        params: [{ name: 'other' }],
                        body: [
                          {
                            kind: 'return',
                            value: bin(
                              '==',
                              call(member(list, 'elementAt'), [name('i')]),
                              name('other')
                            ),
                          },
                        ],
                      },
                    ]
                  ),
                },
              ],
            },
          ]
        )
      );
    }
    return checks.slice(1).reduce((left, right) => bin('||', left, right), checks[0]!);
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
  const taskIds = new Set<string>();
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
        if (e.value.kind === 'numbers') {
          const idx = unit.ir.types.findIndex((dt) => dt.kind === 'number-list');
          return idx >= 0 ? `data:${idx}` : undefined;
        }
        if (e.value.kind === 'texts') {
          const idx = unit.ir.types.findIndex((dt) => dt.kind === 'text-list');
          return idx >= 0 ? `data:${idx}` : undefined;
        }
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
      case 'capOp':
        return unit.expressionTypes.get(e);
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
    for (const effect of s.effects) deliver(effect, ctx);
    if (ctx.task && s.effects.length && host.checkpoint) ctx.out.push(host.checkpoint());
  };

  /** A constant boolean value Dart's flow analysis knows for a test expression. */
  const constBool = (e: IrExpr, env: Env | undefined): boolean | undefined => {
    if (e.kind === 'lit' && e.value.kind === 'bool') return e.value.value;
    if (e.kind === 'state' && env?.staged.has(e.id)) return env.knownBools.get(e.id);
    if (e.kind === 'unary' && e.op === 'not') {
      const inner = constBool(e.value, env);
      return inner === undefined ? undefined : !inner;
    }
    return undefined;
  };

  const textOf = (e: IrExpr | undefined): string => {
    if (e?.kind !== 'lit' || e.value.kind !== 'text')
      throw new Error('an anatomy operation reached Dart lowering without its static name');
    return e.value.value;
  };
  const wholeOf = (e: IrExpr): number | undefined => {
    const value = e.kind === 'lit' && e.value.kind === 'number' ? bitsToNumber(e.value.bits) : NaN;
    return Number.isSafeInteger(value) && !Object.is(value, -0) ? value : undefined;
  };
  /** A number or position of parts compared with a whole number stays an int on both sides. */
  const countTest = (e: Extract<IrExpr, { kind: 'bin' }>, env: Env | undefined) => {
    const op = e.op === 'eq' ? '==' : e.op === 'neq' ? '!=' : BIN[e.op]!;
    const { left, right } = e;
    if (!/^(eq|neq|lte?|gte?)$/.test(e.op) || left.kind !== 'capOp') return undefined;
    const value = wholeOf(right);
    if (left.cap !== 'anatomy' || value === undefined) return undefined;
    // The int of a count or position is what `toDouble` converts.
    const count = expr(left, env);
    if (count.kind !== 'call' || count.fn.kind !== 'member' || count.fn.name !== 'toDouble')
      return undefined;
    return bin(op, count.fn.on, { kind: 'int', value });
  };
  /** One look at the parts of a family. Admission has refused every other operation. */
  const anatomy = (e: Extract<IrExpr, { kind: 'capOp' }>, env: Env | undefined): Expr => {
    const [first, second, third] = e.args;
    const parts = (role: string) => member(member(host.family!(textOf(first)), role), 'ordered');
    const double = (value: Expr) => call(member(value, 'toDouble'));
    if (e.op === 'partsOf') return parts(host.role!(textOf(first), textOf(second)));
    if (e.op === 'indexOfSelf')
      return double(
        call(member(parts(host.role!(textOf(first))), 'indexOf'), [host.self!(textOf(first))])
      );
    const on = expr(first!, env);
    if (e.op === 'length') return double(member(on, 'length'));
    if (e.op === 'get') return member(on, dartMemberName(textOf(second)));
    if (e.op === 'at') {
      const index = wholeOf(second!);
      if (index === 0) return member(on, 'first');
      return call(member(on, 'elementAt'), [
        index === undefined || index < 0
          ? call(member(expr(second!, env), 'toInt'))
          : { kind: 'int', value: index },
      ]);
    }
    // `where` and `indexOfState` compare one state of each part.
    const state = textOf(second);
    const receiver = dataOf(typeOf(first!, env));
    const stateType =
      receiver?.kind === 'parts'
        ? unit.ir.families
            ?.find((family) => family.id === receiver.family)
            ?.roles.find((role) => role.name === receiver.role)
            ?.states.find((item) => item.name === state)?.type
        : undefined;
    if (!stateType) throw new Error(`state ${state} of an unknown role reached Dart lowering`);
    const item = (env ? env.names.scope() : locals()).take('part');
    const read = member(name(item), dartMemberName(state));
    const flag = constBool(third!, env);
    const test: Expr =
      flag === undefined
        ? call(name(sameHelper(stateType)), [read, expr(third!, env)])
        : flag
          ? read
          : { kind: 'unary', op: '!', expr: read };
    const matches = (method: string) =>
      call(member(on, method), [{ kind: 'closure', params: [{ name: item }], body: test }]);
    return e.op === 'where'
      ? call(member(matches('where'), 'toList'))
      : double(matches('indexWhere'));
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
      case 'context': {
        readContexts.add(e.id);
        const consumed = body.consumes.find((item) => item.binding.id === e.id);
        const src = on(memberName.get(e.id)!);
        if (!consumed?.optional) return call(member(src, 'read'));
        const optDt = dataOf(consumed.binding.type);
        if (optDt?.kind !== 'tagged')
          throw new Error(`optional context ${e.id} must be a tagged Option type`);
        type(consumed.binding.type);
        const noneCase = optDt.cases.find((item) => item.tag === 'none')!;
        const someCase = optDt.cases.find((item) => item.tag === 'some')!;
        const noneExpr = call(name(data.variant(consumed.binding.type, 'none').name), [
          call(name(type(noneCase.payload).name)),
        ]);
        const someExpr = call(name(data.variant(consumed.binding.type, 'some').name), [
          call(name(type(someCase.payload).name), [
            {
              kind: 'named',
              name: 'value',
              value: call(member({ kind: 'postfix', op: '!', expr: src }, 'read')),
            },
          ]),
        ]);
        return { kind: 'cond', test: isNull(src, false), then: noneExpr, else: someExpr };
      }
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
          if (hits.length === 0)
            throw new Error(`field ${e.field} does not exist on tagged union ${t}`);
          if (hits.length === 1) {
            if (!narrowed) casts = true;
            const on: Expr = narrowed
              ? v
              : { kind: 'as', expr: v, type: data.variant(t!, hits[0]!.tag) };
            return member(member(on, data.payload(t!)), e.field);
          }
          const payload = data.payload(t!);
          return {
            kind: 'switchExpr',
            subject: v,
            cases: hits.map((arm) => ({
              type: data.variant(t!, arm.tag),
              field: payload,
              bind: 'p',
              value: member(name('p'), e.field),
            })),
            ...(hits.length < dt.cases.length
              ? {
                  fallback: {
                    kind: 'throw',
                    expr: call(name('StateError'), [
                      { kind: 'string', value: `Missing ${e.field}` },
                    ]),
                  },
                }
              : {}),
          };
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
      case 'list': {
        const isNumberList = dataOf(e.type)?.kind === 'number-list';
        const elemType = { name: isNumberList ? 'double' : 'String' };
        return e.items.length
          ? {
              kind: 'call',
              fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
              args: [{ kind: 'list', type: elemType, items: e.items.map(sub) }],
            }
          : isNumberList
            ? { kind: 'list', const: true, type: elemType, items: [] }
            : strings([]);
      }
      case 'cond': {
        // Dart reports the arm a constant test never takes as dead code.
        const known = constBool(e.test, env);
        if (known !== undefined) return expr(known ? e.then : e.else, env);
        const t = env ? narrow(e.test, true, env) : env;
        const f = env ? narrow(e.test, false, env) : env;
        return { kind: 'cond', test: sub(e.test), then: expr(e.then, t), else: expr(e.else, f) };
      }
      case 'bin': {
        const count = countTest(e, env);
        if (count) return count;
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
        if (e.cap === 'text' && e.op === 'fromNumber')
          return call(name(host.support('protoFormatNumber')), [sub(e.args[0]!)]);
        if (e.cap === 'preferences')
          return call(name(host.support('protoPreference')), [
            name('context'),
            { kind: 'string', value: e.op },
          ]);
        if (e.cap === 'anatomy') return anatomy(e, env);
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
    knownBools: new Map(env.knownBools),
    helpers: new Map(env.helpers),
    slots: new Map(env.slots),
    prepared: new Map(env.prepared),
    out,
    ...extra,
  });

  const awaitOperation = (s: Extract<IrStmt, { kind: 'await' }>, env: Env): Expr => {
    const external = unit.ir.externs.find((entry) => entry.binding.id === s.extern)!;
    const args = s.args.map((value) => expr(value, env));
    if (external.intrinsic !== 'delay') {
      if (!host.extern) throw new Error(`extern ${s.extern} has no Dart host binding`);
      return call(host.extern(s.extern), args);
    }
    const delay = call(name(host.support('protoDelay')), [args[0] ?? { kind: 'double', value: 0 }]);
    if (external.binding.type === 'unit') {
      return call(
        member(delay, 'map'),
        [{ kind: 'closure', params: [{ name: '_' }], body: [] }],
        [{ name: 'void' }]
      );
    }
    const schema = dataOf(external.binding.type) as Extract<DataType, { kind: 'tagged' }>;
    const ok = schema.cases.find((entry) => entry.tag === 'ok')!;
    const err = schema.cases.find((entry) => entry.tag === 'err')!;
    const time = env.names.take('time');
    return call(
      member(delay, 'map'),
      [
        {
          kind: 'closure',
          params: [{ name: time }],
          body: {
            kind: 'cond',
            test: bin('==', name(time), { kind: 'null' }),
            then: call(name(data.variant(external.binding.type, 'err').name), [
              call(name(type(err.payload).name), [
                {
                  kind: 'named',
                  name: 'error',
                  value: { kind: 'string', value: 'invalid-duration' },
                },
              ]),
            ]),
            else: call(name(data.variant(external.binding.type, 'ok').name), [
              call(name(type(ok.payload).name), [
                { kind: 'named', name: 'value', value: name(time) },
              ]),
            ]),
          },
        },
      ],
      [type(external.binding.type)]
    );
  };

  const pureExpr = (e: IrExpr, env: Env): boolean => {
    switch (e.kind) {
      case 'lit':
      case 'ref':
      case 'state':
      case 'prop':
      case 'capture':
      case 'prepared':
        return true;
      case 'unary':
      case 'tag':
      case 'hasValue':
        return pureExpr(e.value, env);
      case 'bin':
        return pureExpr(e.left, env) && pureExpr(e.right, env);
      case 'cond':
        return pureExpr(e.test, env) && pureExpr(e.then, env) && pureExpr(e.else, env);
      case 'record':
        return e.fields.every((f) => pureExpr(f.value, env));
      case 'tagged':
        return pureExpr(e.payload, env);
      case 'list':
        return e.items.every((item) => pureExpr(item, env));
      case 'field': {
        if (!pureExpr(e.value, env)) return false;
        const dt = dataOf(typeOf(e.value, env));
        if (dt?.kind === 'record') return true;
        if (dt?.kind === 'tagged')
          return e.field === dt.discriminant || Boolean(caseOf(e.value, env));
        if (dt?.kind === 'presence') return e.value.kind === 'ref' && env.promoted.has(e.value.id);
        return false;
      }
      default:
        return false;
    }
  };

  type TaskJoin = { name: string; fields: readonly string[] };
  const flow = (stmts: readonly IrStmt[], env: Env, fn: Behavior): boolean => {
    const facts = info.behaviors.get(fn.binding.id)!;
    const usedLocals = liveLocals.get(fn.binding.id) ?? facts.usedLocals;
    return emitFlow<Env, TaskJoin>(stmts, env, {
      leaf: (s, ctx) => {
        if (s.kind === 'let') {
          const value = expr(s.value, ctx);
          if (!usedLocals.has(s.binding.id)) {
            if (!pureExpr(s.value, ctx)) ctx.out.push({ kind: 'expr', expr: value });
            return;
          }
          const local = ctx.names.take(s.binding.name);
          ctx.locals.set(s.binding.id, name(local));
          localTypes.set(s.binding.id, s.binding.type);
          ctx.out.push({
            kind: 'final',
            ...(s.value.kind === 'tagged' ? { type: type(s.binding.type) } : {}),
            name: local,
            init: value,
          });
        } else if (s.kind === 'exit') {
          ctx.out.push({ kind: 'break', label: ctx.labels.get(s.label)! });
        } else if (s.kind === 'set') {
          const value = expr(s.value, ctx);
          const field = body.fields.find((f) => f.binding.id === s.target);
          if (field?.constraints) {
            const tmp = ctx.names.take('checkedVal');
            const isList = dataOf(field.binding.type)?.kind === 'number-list';
            ctx.out.push(
              { kind: 'final', name: tmp, init: value },
              {
                kind: 'if',
                cond: isList
                  ? dartNumberListInvalid(name(tmp), field.constraints)
                  : dartNumberInvalid(name(tmp), field.constraints),
                then: [
                  {
                    kind: 'expr',
                    expr: { kind: 'throw', expr: host.failure('constraint-violation') },
                  },
                ],
              }
            );
            if (!ctx.discarded.has(s.target) && liveFields.has(s.target)) {
              const target = ctx.staged.get(s.target) ?? memberName.get(s.target)!;
              ctx.out.push({ kind: 'expr', expr: bin('=', name(target), name(tmp)) });
            }
            return;
          }
          if (ctx.discarded.has(s.target) || !liveFields.has(s.target)) {
            if (!pureExpr(s.value, ctx)) ctx.out.push({ kind: 'expr', expr: value });
            return;
          }
          const target = ctx.staged.get(s.target) ?? memberName.get(s.target)!;
          ctx.out.push({ kind: 'expr', expr: bin('=', name(target), value) });
          if (ctx.staged.has(s.target)) {
            const known = constBool(s.value, ctx);
            if (known !== undefined) ctx.knownBools.set(s.target, known);
            else ctx.knownBools.delete(s.target);
          }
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
              if (!pureExpr(v, ctx)) ctx.out.push({ kind: 'expr', expr: values[i]! });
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
          if (ctx.task) {
            ctx.out.push(
              {
                kind: 'expr',
                expr: call(member(name(ctx.task.invocation), 'complete'), value ? [value] : []),
              },
              { kind: 'return' }
            );
          } else {
            ctx.out.push({
              kind: 'return',
              value:
                ctx.action && !ctx.queued
                  ? host.completed(ctx.action, value ?? { kind: 'null' })
                  : value,
            });
          }
        } else {
          throw new Error(`${s.kind} statements are not admitted to Dart lowering`);
        }
      },
      scope: (s, ctx, inner) => {
        if (!facts.exitedScopes.has(s.label)) return inner(s.body, ctx);
        const label = ctx.names.take('scope');
        const out: Stmt[] = [];
        inner(s.body, fork(ctx, out, { labels: new Map(ctx.labels).set(s.label, label) }));
        ctx.knownBools.clear();
        ctx.out.push({ kind: 'block', label, body: out });
        return false;
      },
      branch: (s, ctx, _split, _join, arm) => {
        const sub = (stmts: readonly IrStmt[], next: Env) => {
          const out: Stmt[] = [];
          const done = arm(stmts, fork(next, out));
          return [out, done] as const;
        };
        if (s.kind === 'if') {
          const known = constBool(s.test, ctx);
          if (known !== undefined) return arm(known ? s.then : s.else, ctx);
          const cond = expr(s.test, ctx);
          const [then, left] = sub(s.then, narrow(s.test, true, ctx));
          const [other, right] = sub(s.else, narrow(s.test, false, ctx));
          ctx.knownBools.clear();
          ctx.out.push({
            kind: 'if',
            cond,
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
        ctx.knownBools.clear();
        ctx.out.push({
          kind: 'if',
          cond: bind ? subject : isNull(subject, true),
          bind,
          then: some,
          ...(none.length ? { else: none } : {}),
        });
        return left && right;
      },
      ...(env.task
        ? {
            task: {
              plan: env.task.plan,
              join: (_continuation, ctx, _outer, emitBody) => {
                const joinName = ctx.names.take('continueTask');
                const fields = [...ctx.staged.keys()];
                const joinNames = ctx.names.scope();
                const joinStaged = new Map<string, string>();
                const params: Param[] = fields.map((id) => {
                  const field = body.fields.find((entry) => entry.binding.id === id)!;
                  const paramName = joinNames.take(`pending_${field.binding.name}`);
                  joinStaged.set(id, paramName);
                  return { name: paramName, type: type(field.binding.type) };
                });
                const joinOut: Stmt[] = [];
                const joinEnv = fork(ctx, joinOut, {
                  names: joinNames,
                  staged: joinStaged,
                  knownBools: new Map(),
                });
                emitPendingHelpers(ctx.task!.facts, joinEnv);
                emitBody(joinEnv);
                ctx.out.push({
                  kind: 'function',
                  ret: { name: 'void' },
                  name: joinName,
                  params,
                  body: joinOut,
                });
                return { name: joinName, fields };
              },
              finish: (ctx, join) => {
                if (join) {
                  ctx.out.push({
                    kind: 'expr',
                    expr: call(
                      name(join.name),
                      join.fields.map((id) => name(ctx.staged.get(id) ?? memberName.get(id)!))
                    ),
                  });
                } else {
                  ctx.out.push({
                    kind: 'expr',
                    expr: call(member(name(ctx.task!.invocation), 'complete')),
                  });
                }
                ctx.out.push({ kind: 'return' });
              },
              suspend: (s, continuation, ctx, _join, resume) => {
                const operation = awaitOperation(s, ctx);
                const external = unit.ir.externs.find((entry) => entry.binding.id === s.extern)!;
                const nextNames = ctx.names.scope();
                const resumeOut: Stmt[] = [];
                const nextEnv = fork(ctx, resumeOut, {
                  names: nextNames,
                  knownBools: new Map(),
                });
                const hasBound = Boolean(
                  s.binding &&
                  (usedLocals.has(s.binding.id) || data.listKind(s.binding.type) !== null)
                );
                const valName = hasBound ? nextNames.take(s.binding!.name) : '_';
                if (s.binding && hasBound) {
                  localTypes.set(s.binding.id, s.binding.type);
                  if (data.listKind(s.binding.type)) {
                    const snapshot = nextNames.take(`${valName}Snapshot`);
                    resumeOut.push({
                      kind: 'final',
                      name: snapshot,
                      init: snapshotListExpr(name(valName), s.binding.type),
                    });
                    nextEnv.locals.set(s.binding.id, name(snapshot));
                  } else {
                    nextEnv.locals.set(s.binding.id, name(valName));
                  }
                }
                stage(ctx.task!.facts, nextEnv, continuation.body);
                resume(nextEnv);
                ctx.out.push(
                  {
                    kind: 'expr',
                    expr: call(
                      member(name(ctx.task!.invocation), 'wait'),
                      [
                        { kind: 'arrow', value: operation },
                        { kind: 'closure', params: [{ name: valName }], body: resumeOut },
                      ],
                      [type(external.binding.type)]
                    ),
                  },
                  { kind: 'return' }
                );
              },
            },
          }
        : {}),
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
      ctx.out.push({
        kind: 'final',
        ...(s.value.kind === 'tagged' ? { type: type(t) } : {}),
        name: local,
        init: subject,
      });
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
    ctx.knownBools.clear();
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
  /** One committed effect through the dispatcher; a guarded one only when its slot was filled. */
  const deliver = (effect: CommitEffect, ctx: Env): void => {
    const send = (env: Env): Stmt => {
      if (effect.kind === 'emit') {
        const signal = body.signals.find((x) => x.id === effect.target)!;
        return host.emit(signal.name, signal.type === 'unit' ? undefined : expr(effect.value, env));
      }
      if (effect.effect === 'start') {
        taskIds.add(effect.fn);
        requested.add(effect.fn);
        const startCall = call(
          name(methodName(effect.fn)),
          effect.args.map((a) => expr(a, env))
        );
        if (!host.scheduleEffect)
          throw new Error('task start effect requires a Flutter host scheduler');
        return host.scheduleEffect(startCall);
      }
      if (effect.effect === 'cancel') {
        const group = host.taskGroup?.(effect.fn);
        if (!group || !host.scheduleEffect)
          throw new Error('task cancel effect requires a Flutter task group');
        return host.scheduleEffect(call(member(name(group), 'cancel')));
      }
      if (effect.effect === 'cap' && effect.cap === 'focusRoving' && host.scheduleEffect)
        return host.scheduleEffect(call(member(host.roving!(), effect.op!)));
      if (effect.effect === 'cap' && effect.cap === 'anatomy' && host.scheduleEffect) {
        const [part, detail, ...args] = effect.args;
        const on = expr(part!, env);
        if (effect.op === 'call')
          return host.scheduleEffect(
            call(
              member(on, dartMemberName(textOf(detail))),
              args.map((a) => expr(a, env))
            )
          );
        const options = detail ? JSON.parse(textOf(detail)) : {};
        return host.scheduleEffect(
          call(
            member(on, 'focusSelf'),
            options.preventScroll
              ? [{ kind: 'named', name: 'preventScroll', value: { kind: 'bool', value: true } }]
              : []
          )
        );
      }
      throw new Error(`${effect.effect} committed effects are not admitted to Dart lowering`);
    };
    if (!effect.guard) {
      ctx.out.push(send(ctx));
      return;
    }
    const slot = ctx.slots.get(effect.guard);
    if (!slot?.name) throw new Error('a guarded effect reached Dart lowering without its slot');
    const operands = slot.operands.map(() => ctx.names.take('prepared'));
    const inner = fork(ctx, []);
    inner.prepared.set(effect.guard, operands);
    let subject: Expr = name(slot.name);
    if (ctx.task) {
      const snapshot = ctx.names.take('effectSnapshot');
      ctx.out.push(
        { kind: 'final', name: snapshot, init: name(slot.name) },
        { kind: 'expr', expr: bin('=', name(slot.name), { kind: 'null' }) }
      );
      subject = name(snapshot);
    }
    ctx.out.push({
      kind: 'if',
      cond: subject,
      ...(operands.length ? { destructure: operands } : { pattern: { kind: 'emptyRecord' } }),
      then: [send(inner)],
    });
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
    knownBools: new Map(),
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
  /** Local functions for pure helpers that read staged fields in `env.staged`. */
  const emitPendingHelpers = (facts: BehaviorFacts, env: Env) => {
    const seen = new Set<string>();
    const visit = (id: string) => {
      const fn = byId.get(id);
      const callee = info.behaviors.get(id);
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
      const inner = fork(env, []);
      delete inner.action;
      delete inner.queued;
      delete inner.task;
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
  /** Pending locals of a staged entry or task segment, then local functions for helpers reading them. */
  const stage = (facts: BehaviorFacts, env: Env, statements?: readonly IrStmt[]) => {
    const staged = new Map<string, string>();
    const discarded = new Set<string>();
    if (facts.execution.stageWrites) {
      const fields = facts.task
        ? (facts.task.segmentFields.get(statements?.[0]!) ?? [])
        : facts.writes;
      for (const id of fields) {
        if (!liveFields.has(id) || (!facts.reads.has(id) && !facts.publishedFields.has(id))) {
          discarded.add(id);
          continue;
        }
        const field = body.fields.find((f) => f.binding.id === id)!;
        const local = env.names.take(
          host.transactional || facts.task ? `pending_${field.binding.name}` : field.binding.name
        );
        staged.set(id, local);
        env.out.push({ kind: 'var', name: local, init: name(memberName.get(id)!) });
      }
    }
    env.staged = staged;
    env.discarded = discarded;
    env.knownBools = new Map();
    emitPendingHelpers(facts, env);
  };
  const snapshotParams = (fn: Behavior, env: Env, out: Stmt[] = env.out) => {
    for (const p of fn.params) {
      if (!data.listKind(p.type)) continue;
      const current = (env.locals.get(p.id)! as Extract<Expr, { kind: 'name' }>).name;
      const snapshot = env.names.take(`${current}Snapshot`);
      out.push({
        kind: 'final',
        name: snapshot,
        init: snapshotListExpr(name(current), p.type),
      });
      env.locals.set(p.id, name(snapshot));
    }
  };
  const method = (fn: Behavior, mode: 'pure' | 'action' | 'task'): Member => {
    const env = emptyEnv(locals());
    const params = bindParams(fn, env);
    const facts = info.behaviors.get(fn.binding.id)!;
    let ret = type(fn.binding.type);
    if (mode === 'task') {
      snapshotParams(fn, env);
      const invocation = env.names.take('task');
      const taskOut: Stmt[] = [];
      const taskEnv = fork(env, taskOut, {
        task: { invocation, facts, plan: facts.task! },
      });
      stage(facts, taskEnv, fn.body);
      flow(fn.body, taskEnv, fn);
      const group = host.taskGroup!(fn.binding.id);
      const startExpr = call(member(name(group), 'start'), [
        { kind: 'closure', params: [{ name: invocation }], body: taskOut },
      ]);
      env.out.push({ kind: 'return', value: startExpr });
      return {
        kind: 'method',
        ret: { name: host.support('ProtoTaskInvocation'), args: [ret] },
        name: methodName(fn.binding.id),
        params,
        body: env.out,
      };
    }
    const preamble: Stmt[] = [];
    if (mode === 'action') {
      snapshotParams(fn, env, queue ? preamble : env.out);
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
      fn: member(name(queue.name), info.partActions.has(fn.binding.id) ? 'runWithParts' : 'run'),
      types: [ret],
      args: [{ kind: 'closure', body: env.out }],
    };
    return {
      kind: 'method',
      ret: host.completedType(ret),
      name: methodName(fn.binding.id),
      params,
      body: [...preamble, { kind: 'return', value: run }],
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
    numberInvalid: dartNumberInvalid,
    numberListInvalid: dartNumberListInvalid,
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
        .map((id) => out.get(id) ?? actionMethods.get(id)!);
    },
  };
}
