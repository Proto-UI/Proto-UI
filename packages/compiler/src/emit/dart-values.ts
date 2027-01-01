/**
 * Shared types, AST constructors, literals, environment helpers, data-registry setup,
 * and numeric constraint checks for native Dart lowering.
 */
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import {
  bitsToNumber,
  type ComponentBody,
  type ComponentIR,
  type LiteralValue,
  type ValueType,
} from '../ir.ts';
import type { BehaviorFacts, BodyAnalysis, TaskPlan } from '../middle.ts';
import type { NameAllocator } from './names.ts';
import type { Arg, Expr, Member, Param, Stmt, Type } from './dart-ast.ts';
import { DartData, type DartTypeSource } from './dart-data.ts';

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
  /** Private method requesting focus on this body after a commit. */
  requestFocus?: string;
  /** The field that takes what a commit asks of this capability. */
  asked?(cap: string): Expr;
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
  /** The stable identity of the object this body joined in [family], or empty when absent. */
  idOfSelf?(family: string): Expr;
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

export interface DartEnv {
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

export type TaskJoin = { name: string; fields: readonly string[] };

export const BIN: Record<string, Extract<Expr, { kind: 'binary' }>['op']> = {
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

export const name = (n: string): Expr => ({ kind: 'name', name: n });
export const call = (fn: Expr, args: Arg[] = [], types?: Type[]): Expr => ({
  kind: 'call',
  fn,
  args,
  ...(types?.length ? { types } : {}),
});
export const member = (on: Expr, n: string): Expr => ({ kind: 'member', on, name: n });
export const bin = (
  op: Extract<Expr, { kind: 'binary' }>['op'],
  left: Expr,
  right: Expr
): Expr => ({
  kind: 'binary',
  op,
  left,
  right,
});
export const isNull = (e: Expr, present: boolean): Expr =>
  bin(present ? '!=' : '==', e, { kind: 'null' });

export const emptyEnv = (names: NameAllocator): DartEnv => ({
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

export const forkEnv = (env: DartEnv, out: Stmt[], extra: Partial<DartEnv> = {}): DartEnv => ({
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

export const snapshotListExpr = (
  data: DartData,
  value: Expr,
  t: ValueType,
  support: (name: string) => string
): Expr => {
  if (data.data(t)?.kind === 'plain') return call(name(support('protoPlain')), [value]);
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

export const strings = (values: readonly string[]): Expr => ({
  kind: 'list',
  const: true,
  type: { name: 'String' },
  items: values.map((value) => ({ kind: 'string', value })),
});

export const dartNumber = (v: number): Expr =>
  v < 0 && Number.isFinite(v)
    ? { kind: 'unary', op: '-', expr: { kind: 'double', value: -v } }
    : { kind: 'double', value: v };

export const literal = (lit: LiteralValue): Expr => {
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

export const dartNumberInvalid = (host: DartHost, val: Expr, spec: NumberConstraints): Expr => {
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

export const dartNumberListInvalid = (
  host: DartHost,
  list: Expr,
  spec: NumberListConstraints
): Expr => {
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
        body: [{ kind: 'return', value: dartNumberInvalid(host, name('item'), spec) }],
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
                  call(member(list, 'elementAt'), [bin('+', name('i'), { kind: 'int', value: 1 })])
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
