/**
 * Rust statements over the shared checked traversal (`emitFlow`) for pure helpers,
 * directly committed actions and owned tasks.
 */
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import {
  numberBits,
  type CommitEffect,
  type Expr as IrExpr,
  type Stmt as IrStmt,
  type ValueType,
} from '../ir.ts';
import { statementsTerminate, type BehaviorFacts } from '../middle.ts';
import {
  copyRustOrigin,
  path,
  withRustOrigin,
  withRustOriginAll,
  type Arm,
  type Block,
  type Expr,
  type Stmt,
  type Type,
} from './rust-ast.ts';
import { emitFlow, type FlowBranch } from './flow.ts';
import {
  rNumber,
  type NarrowedTags,
  type RustEnv,
  type RustExprs,
  type RustPath,
  type Val,
} from './rust-expr.ts';
import { rBin, rBool, rCall, rDeref, rIdent, rMethod, rPath, type RustTypes } from './rust-data.ts';

export type FlowMode = 'pure' | 'direct' | 'value' | 'task';

export type RustTaskCapture =
  | { kind: 'local'; id: string; type: ValueType }
  | { kind: 'slot'; id: string; operands: readonly ValueType[] };

export interface RustTaskSegment {
  name: string;
  fnIndex: number;
  captures: readonly RustTaskCapture[];
  awaited?: { id: string; name: string; type: ValueType };
  carryState: boolean;
  body: Block;
}

export interface RustFlowTaskHost {
  fnIndex: number;
  writtenFields: readonly { index: number; type: ValueType }[];
  nextSegId(): number;
  externParams(externId: string): readonly ValueType[];
  complete(value?: Expr): Expr;
  fail(failure: Expr): Expr;
  awaiting(
    externId: string,
    args: readonly Expr[],
    segmentMethod: string,
    carryVars: readonly string[],
    awaitedVar?: string
  ): Expr;
  callJoin(joinMethod: string, args: readonly Expr[]): Expr;
  initPending(fieldIndex: number): Stmt;
  addSegment(segment: RustTaskSegment): void;
}

interface RustTaskJoin {
  name: string;
  captures: readonly RustTaskCapture[];
}

export interface RustFlowContext extends RustEnv {
  mode: FlowMode;
  out: Stmt[];
  seq: { n: number };
  labels: ReadonlyMap<string, string>;
  /** Effect slots declared so far: their local name and operand types. */
  slots: Map<string, { name: string; operands: readonly ValueType[] }>;
}

export interface RustFlowHost {
  /** Declared type of a field, a signal's payload. */
  typeOf(id: string): ValueType;
  /** Storage write of a field, to native storage or to its staged value. */
  write(field: string, value: Expr): Expr;
  /** Publication of a successful commit of these fields, then its delivered effects. */
  commit(fields: readonly string[], effects: Stmt[]): Stmt[];
  /** Delivery of a signal with its owned value. */
  emit(signal: string, value: Expr): Stmt;
  /** Start an owned task after commit with owned argument expressions. */
  startTask?(taskFn: string, args: readonly Expr[]): Stmt;
  /** Cancel an owned task after commit. */
  cancelTask?(taskFn: string): Stmt;
  /** Terminal outcome for a directly committed action that completes successfully. */
  committed(): Expr;
  /** Terminal outcome for a directly committed action that reports a failure. */
  failed(reason: Expr): Expr;
  failure(reason: string, source: IrStmt['source']): Expr;
  /** Optional declarative numeric / numeric-list constraint for a state field. */
  fieldConstraints?(
    field: string
  ): { constraints: NumberConstraints | NumberListConstraints; isList: boolean } | undefined;
  /** Host bindings for CPS task segments when lowering a task behavior. */
  task?: RustFlowTaskHost;
}

const exprStmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
export const returnStmt = (value?: Expr): Stmt => exprStmt({ kind: 'return', value });

export function rustNumberInvalid(val: Expr, spec: NumberConstraints): Expr {
  const checks: Expr[] = [{ kind: 'unary', op: '!', expr: rMethod(val, 'is_finite') }];
  if (spec.integer) {
    checks.push(rBin('!=', rMethod(val, 'fract'), rNumber(numberBits(0))));
  }
  if (spec.min !== undefined) {
    checks.push(rBin('<', val, rNumber(numberBits(spec.min))));
  }
  if (spec.max !== undefined) {
    checks.push(rBin('>', val, rNumber(numberBits(spec.max))));
  }
  if (spec.step !== undefined) {
    const base = spec.stepBase ?? spec.min ?? 0;
    const baseLit = rNumber(numberBits(base));
    const stepLit = rNumber(numberBits(spec.step));
    const nearest = rMethod(rBin('/', rBin('-', val, baseLit), stepLit), 'round');
    const aligned = rBin('+', baseLit, rBin('*', nearest, stepLit));
    const tol = rMethod(rBin('*', rNumber(numberBits(1e-9)), rMethod(stepLit, 'abs')), 'max', [
      rBin(
        '*',
        rNumber(numberBits(1e-12)),
        rMethod(rMethod(rNumber(numberBits(1)), 'max', [rMethod(val, 'abs')]), 'max', [
          rMethod(baseLit, 'abs'),
        ])
      ),
    ]);
    checks.push(rBin('>', rMethod(rBin('-', val, aligned), 'abs'), tol));
  }
  return checks.slice(1).reduce((left, right) => rBin('||', left, right), checks[0]!);
}

export function rustNumberListInvalid(list: Expr, spec: NumberListConstraints): Expr {
  const checks: Expr[] = [];
  if (spec.minLength !== undefined) {
    checks.push(rBin('<', rMethod(list, 'len'), { kind: 'int', value: spec.minLength }));
  }
  if (spec.maxLength !== undefined) {
    checks.push(rBin('>', rMethod(list, 'len'), { kind: 'int', value: spec.maxLength }));
  }
  checks.push(
    rMethod(rMethod(list, 'iter'), 'any', [
      {
        kind: 'closure',
        params: [{ pat: rIdent('item') }],
        body: rustNumberInvalid(rDeref(rPath('item')), spec),
      },
    ])
  );
  if (spec.sorted === 'asc' || spec.sorted === 'desc') {
    checks.push(
      rMethod(
        rMethod(rMethod(list, 'iter'), 'zip', [
          rMethod(rMethod(list, 'iter'), 'skip', [{ kind: 'int', value: 1 }]),
        ]),
        'any',
        [
          {
            kind: 'closure',
            params: [{ pat: { kind: 'tuple', items: [rIdent('a'), rIdent('b')] } }],
            body: rBin(spec.sorted === 'asc' ? '>' : '<', rDeref(rPath('a')), rDeref(rPath('b'))),
          },
        ]
      )
    );
  }
  if (spec.unique) {
    checks.push(
      rMethod(rMethod(rMethod(list, 'iter'), 'enumerate'), 'any', [
        {
          kind: 'closure',
          params: [{ pat: { kind: 'tuple', items: [rIdent('idx'), rIdent('left')] } }],
          body: rMethod(
            rMethod(rMethod(list, 'iter'), 'skip', [
              rBin('+', rPath('idx'), { kind: 'int', value: 1 }),
            ]),
            'any',
            [
              {
                kind: 'closure',
                params: [{ pat: rIdent('right') }],
                body: rBin('==', rDeref(rPath('left')), rDeref(rPath('right'))),
              },
            ]
          ),
        },
      ])
    );
  }
  return checks.length
    ? checks.slice(1).reduce((left, right) => rBin('||', left, right), checks[0]!)
    : rBool(false);
}

/** A trailing `return v;` becomes the block's value. */
export function finishBlock(stmts: Stmt[], tail?: Expr): Block {
  const last = stmts.at(-1);
  if (!tail && last?.kind === 'expr' && last.expr.kind === 'return' && last.expr.value) {
    copyRustOrigin(last, last.expr.value);
    return { stmts: stmts.slice(0, -1), tail: last.expr.value };
  }
  return { stmts, tail };
}

export interface RustFnInfo {
  phase: string;
  params: readonly ValueType[];
}

export function rustFlow(
  types: RustTypes,
  x: RustExprs,
  host: RustFlowHost,
  facts: BehaviorFacts,
  fn: (id: string) => RustFnInfo,
  /** Result type of the behavior. */
  result: ValueType
) {
  const outcome = (mode: FlowMode, value: Expr | undefined, failed = false): Expr => {
    if (mode === 'pure') return value ?? { kind: 'tuple', items: [] };
    if (mode === 'task') return failed ? host.task!.fail(value!) : host.task!.complete(value);
    if (mode === 'value')
      return rCall(`p::ValueCompletion::${failed ? 'Failed' : 'Committed'}`, [
        value ?? { kind: 'tuple', items: [] },
      ]);
    return failed ? host.failed(value!) : host.committed();
  };
  const failAs = (mode: FlowMode) => (reason: string, source: IrStmt['source']) =>
    outcome(mode, host.failure(reason, source), true);
  const captureType = (cap: RustTaskCapture): Type =>
    cap.kind === 'local'
      ? types.type(cap.type)
      : {
          kind: 'path',
          path: path('Option', [{ kind: 'tuple', items: cap.operands.map((t) => types.type(t)) }]),
        };
  const declaredTags = (type: ValueType): readonly string[] => {
    const dt = types.data(type);
    return dt?.kind === 'presence'
      ? ['omitted', 'present']
      : dt?.kind === 'tagged'
        ? dt.cases.map((c) => c.tag)
        : [];
  };
  const fork = (
    ctx: RustFlowContext,
    out: Stmt[],
    extra: Partial<RustFlowContext> = {}
  ): RustFlowContext => ({
    ...ctx,
    out,
    locals: new Map(ctx.locals),
    narrowed: new Map(ctx.narrowed),
    tags: new Map<string, NarrowedTags>(ctx.tags),
    discriminants: new Map<string, RustPath>(ctx.discriminants),
    slots: new Map(ctx.slots),
    ...extra,
  });
  const setPathTags = (
    ctx: RustFlowContext,
    target: RustPath,
    tags: ReadonlySet<string>,
    payload?: Expr
  ): void => {
    const tagsMap = ctx.tags as Map<string, NarrowedTags>;
    const narrowedMap = ctx.narrowed as Map<string, readonly [string, Expr?]>;
    tagsMap.set(target.key, { path: target, tags });
    if (tags.size === 1) {
      const [only] = tags;
      const prev = narrowedMap.get(target.key);
      const kept = payload ?? (prev?.[0] === only ? prev[1] : undefined);
      narrowedMap.set(target.key, kept ? [only!, kept] : [only!]);
    } else {
      narrowedMap.delete(target.key);
    }
  };
  const mergeLive = (ctx: RustFlowContext, live: readonly RustFlowContext[]): void => {
    const keys = new Set<string>([
      ...(ctx.tags?.keys() ?? []),
      ...live.flatMap((b) => [...(b.tags?.keys() ?? [])]),
    ]);
    const outTags = ctx.tags as Map<string, NarrowedTags>;
    const outNarrowed = ctx.narrowed as Map<string, readonly [string, Expr?]>;
    for (const key of keys) {
      const entries = [ctx.tags?.get(key), ...live.map((b) => b.tags?.get(key))].filter(
        (entry): entry is NarrowedTags => entry !== undefined && ctx.locals.has(entry.path.root)
      );
      const first = entries[0];
      if (!first || entries.some((e) => e.path.type !== first.path.type)) {
        outTags.delete(key);
        outNarrowed.delete(key);
        continue;
      }
      const declared = declaredTags(first.path.type);
      if (!declared.length) continue;
      const union = new Set(live.flatMap((b) => [...(b.tags?.get(key)?.tags ?? declared)]));
      outTags.set(key, { path: first.path, tags: union });
      if (union.size === 1) {
        const [only] = union;
        if (outNarrowed.get(key)?.[0] !== only) outNarrowed.set(key, [only!]);
      } else {
        outNarrowed.delete(key);
      }
    }
  };
  const scopeExits = new Map<string, RustFlowContext[]>();

  /** One committed effect, after its publication; a guarded one only when its slot was filled. */
  const effect = (e: CommitEffect, ctx: RustFlowContext): Stmt[] => {
    const deliver = (effectCtx: RustFlowContext): Stmt[] => {
      if (e.kind === 'emit')
        return [
          host.emit(e.target, x.own(x.expr(e.value, effectCtx, true), host.typeOf(e.target))),
        ];
      if (e.effect === 'start' && host.startTask) {
        const argStmts: Stmt[] = [];
        const argPaths: Expr[] = e.args.map((arg, i) => {
          const name = `start_arg_${++ctx.seq.n}`;
          argStmts.push({
            kind: 'let',
            pat: rIdent(name),
            init: x.own(x.expr(arg, effectCtx, true), fn(e.fn).params[i]!),
          });
          return rPath(name);
        });
        return [...argStmts, host.startTask(e.fn, argPaths)];
      }
      if (e.effect === 'cancel' && host.cancelTask) return [host.cancelTask(e.fn)];
      throw new Error(`${e.effect} effects are not admitted to Rust lowering`);
    };
    if (!e.guard) return [...withRustOriginAll(deliver(ctx), e.source)];
    const slot = ctx.slots.get(e.guard)!;
    const held = `prepared_${++ctx.seq.n}`;
    const prepared = new Map(ctx.prepared).set(e.guard, {
      e: rPath(held),
      operands: slot.operands,
    });
    return [
      withRustOrigin(
        exprStmt({
          kind: 'if',
          cond: {
            kind: 'let',
            pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent(held)] },
            expr: { kind: 'method', on: rPath(slot.name), name: 'take', args: [] },
          },
          then: { stmts: [...withRustOriginAll(deliver({ ...ctx, prepared }), e.source)] },
        }),
        e.source
      ),
    ];
  };
  const narrowAfterBranch = (
    s: FlowBranch,
    ctx: RustFlowContext
  ): { narrowed: RustEnv['narrowed']; tags?: RustEnv['tags'] } => {
    const typeOf = (expr: IrExpr) => (expr.kind === 'ref' ? ctx.locals.get(expr.id)?.t : undefined);
    const terminates = (stmts: readonly IrStmt[]) =>
      statementsTerminate(stmts, types.ir.types, typeOf);
    if (s.kind === 'if') {
      const leftEnds = terminates(s.then);
      const rightEnds = terminates(s.else);
      if (leftEnds && !rightEnds) return x.narrow(s.test, false, ctx);
      if (!leftEnds && rightEnds) return x.narrow(s.test, true, ctx);
      return { narrowed: ctx.narrowed, tags: ctx.tags };
    }
    if (s.mode === 'tagged') {
      const target = x.pathOf(s.value, ctx);
      const dt = target ? types.data(target.type) : undefined;
      if (target && dt?.kind === 'tagged') {
        const ended = new Set(s.cases.filter((arm) => terminates(arm.body)).map((arm) => arm.tag));
        const surviving = dt.cases.map((c) => c.tag).filter((tag) => !ended.has(tag));
        if (surviving.length === 1) {
          const tags = new Map<string, NarrowedTags>(ctx.tags);
          tags.set(target.key, { path: target, tags: new Set(surviving) });
          const narrowed = new Map(ctx.narrowed);
          narrowed.set(target.key, [surviving[0]!]);
          return { narrowed, tags };
        }
      }
    }
    return { narrowed: ctx.narrowed, tags: ctx.tags };
  };
  const emitTaskSeg = (
    name: string,
    captures: readonly RustTaskCapture[],
    awaited: RustTaskSegment['awaited'],
    carryState: boolean,
    inherited: {
      read: RustEnv['read'];
      narrowed: RustEnv['narrowed'];
      tags?: RustEnv['tags'];
    },
    emitSegment: (ctx: RustFlowContext) => void
  ): void => {
    const task = host.task!;
    const out: Stmt[] = [];
    for (const w of task.writtenFields) {
      out.push(task.initPending(w.index));
      if (carryState) {
        out.push(
          exprStmt({
            kind: 'if',
            cond: {
              kind: 'let',
              pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('value')] },
              expr: rPath(`write_${w.index}`),
            },
            then: {
              stmts: [exprStmt(rMethod(rPath(`pending_${w.index}`), 'write', [rPath('value')]))],
            },
          })
        );
      }
    }
    const locals = new Map<string, Val>();
    const slots = new Map<string, { name: string; operands: readonly ValueType[] }>();
    captures.forEach((cap, i) => {
      if (cap.kind === 'local')
        locals.set(cap.id, { e: rPath(`cap_${i}`), t: cap.type, owned: true });
      else slots.set(cap.id, { name: `cap_${i}`, operands: cap.operands });
    });
    if (awaited) locals.set(awaited.id, { e: rPath(awaited.name), t: awaited.type, owned: true });
    // Pattern bindings do not cross method boundaries; keep only the narrowed tags for carried roots.
    const tags = new Map<string, NarrowedTags>();
    for (const [key, entry] of inherited.tags ?? []) {
      if (locals.has(entry.path.root)) tags.set(key, entry);
    }
    const narrowed = new Map<string, readonly [string, Expr?]>();
    for (const [key, [tag]] of inherited.narrowed) {
      const root = key.split('.')[0]!;
      if (locals.has(root)) narrowed.set(key, [tag]);
    }
    const segCtx: RustFlowContext = {
      locals,
      narrowed,
      tags,
      discriminants: new Map(),
      read: inherited.read,
      lastUse: facts.lastUse,
      mode: 'task',
      fail: failAs('task'),
      out,
      seq: { n: 0 },
      labels: new Map(),
      slots,
    };
    emitSegment(segCtx);
    task.addSegment({
      name,
      fnIndex: task.fnIndex,
      captures,
      awaited,
      carryState,
      body: finishBlock(segCtx.out),
    });
  };
  const run = (stmts: readonly IrStmt[], initial: RustFlowContext): boolean =>
    emitFlow<RustFlowContext, RustTaskJoin>(stmts, initial, {
      leaf: (s, ctx) => {
        const startOut = ctx.out.length;
        const locals = ctx.locals as Map<string, Val>;
        if (s.kind === 'let') {
          const name = `local_${++ctx.seq.n}`;
          const disc = x.discriminant(s.value, ctx);
          const v = x.expr(s.value, ctx, true);
          const init = x.own(v, s.binding.type);
          ctx.out.push({ kind: 'let', pat: rIdent(name), type: types.type(s.binding.type), init });
          locals.set(s.binding.id, { e: rPath(name), t: s.binding.type, owned: true });
          const discs = ctx.discriminants as Map<string, RustPath>;
          if (disc) discs.set(s.binding.id, disc);
          else discs.delete(s.binding.id);
        } else if (s.kind === 'effect-slot') {
          const name = `effect_${++ctx.seq.n}`;
          ctx.slots.set(s.id, { name, operands: s.operands });
          ctx.out.push({
            kind: 'let',
            pat: rIdent(name, true),
            type: {
              kind: 'path',
              path: path('Option', [
                { kind: 'tuple', items: s.operands.map((t) => types.type(t)) },
              ]),
            },
            init: rPath('None'),
          });
        } else if (s.kind === 'prepare') {
          const { operands } = ctx.slots.get(s.slot)!;
          const values = s.values.map((v, i) => x.own(x.expr(v, ctx, true), operands[i]!));
          ctx.out.push(
            exprStmt({
              kind: 'binary',
              op: '=',
              left: rPath(ctx.slots.get(s.slot)!.name),
              right: rCall('Some', [{ kind: 'tuple', items: values }]),
            })
          );
        } else if (s.kind === 'exit') {
          scopeExits.get(s.label)?.push(fork(ctx, []));
          ctx.out.push(exprStmt({ kind: 'break', label: ctx.labels.get(s.label)! }));
        } else if (s.kind === 'set') {
          const val = x.own(x.expr(s.value, ctx, true), host.typeOf(s.target));
          const constrained = host.fieldConstraints?.(s.target);
          if (constrained) {
            const tmp = `__pui_checked_${++ctx.seq.n}`;
            ctx.out.push(
              { kind: 'let', pat: rIdent(tmp), init: val },
              exprStmt({
                kind: 'if',
                cond: constrained.isList
                  ? rustNumberListInvalid(rPath(tmp), constrained.constraints)
                  : rustNumberInvalid(rPath(tmp), constrained.constraints),
                then: {
                  stmts: [
                    withRustOrigin(
                      returnStmt(
                        outcome(ctx.mode, host.failure('constraint-violation', s.source), true)
                      ),
                      s.source
                    ),
                  ],
                },
              }),
              exprStmt(host.write(s.target, rPath(tmp)))
            );
          } else {
            ctx.out.push(exprStmt(host.write(s.target, val)));
          }
        } else if (s.kind === 'call' && (!s.effect || s.effect === 'invoke')) {
          const callee = fn(s.fn);
          if (callee.phase !== 'pure' && callee.phase !== 'init')
            throw new Error('an action invocation reached Rust lowering unresolved');
          ctx.out.push(exprStmt(x.expr({ kind: 'call', fn: s.fn, args: s.args }, ctx).e));
        } else if (s.kind === 'commit') {
          ctx.out.push(
            ...host.commit(
              s.fields,
              s.effects.flatMap((e) => effect(e, ctx))
            )
          );
        } else if (s.kind === 'fail') {
          ctx.out.push(returnStmt(outcome(ctx.mode, host.failure(s.reason, s.source), true)));
        } else if (s.kind === 'return') {
          const value = s.value ? x.own(x.expr(s.value, ctx, true), result) : undefined;
          ctx.out.push(returnStmt(outcome(ctx.mode, value)));
        } else {
          throw new Error(`${s.kind} statements are not admitted to Rust lowering`);
        }
        const leafName =
          s.kind === 'let' ? s.binding.name : s.kind === 'effect-slot' ? s.name : undefined;
        for (let i = startOut; i < ctx.out.length; i++) {
          withRustOrigin(ctx.out[i]!, s.source, leafName);
        }
      },
      scope: (s, ctx, body) => {
        const label = `scope_${++ctx.seq.n}`;
        const out: Stmt[] = [];
        const exits: RustFlowContext[] = [];
        scopeExits.set(s.label, exits);
        const inner = fork(ctx, out, { labels: new Map(ctx.labels).set(s.label, label) });
        let done: boolean;
        try {
          done = body(s.body, inner);
        } finally {
          scopeExits.delete(s.label);
        }
        ctx.out.push(
          withRustOrigin(exprStmt({ kind: 'block', label, block: { stmts: out } }), s.source)
        );
        const live = [...exits, ...(done ? [] : [inner])];
        if (live.length) mergeLive(ctx, live);
        return !live.length;
      },
      branch: (s, ctx, split, _join, arm) => {
        if (s.kind === 'if') {
          const thenNarrow = x.narrow(s.test, true, ctx);
          const elseNarrow = x.narrow(s.test, false, ctx);
          const thenCtx = fork(ctx, [], {
            narrowed: new Map(thenNarrow.narrowed),
            tags: new Map<string, NarrowedTags>(thenNarrow.tags),
          });
          const elseCtx = fork(ctx, [], {
            narrowed: new Map(elseNarrow.narrowed),
            tags: new Map<string, NarrowedTags>(elseNarrow.tags),
          });
          const left = arm(s.then, thenCtx);
          const right = arm(s.else, elseCtx);
          ctx.out.push(
            withRustOrigin(
              exprStmt({
                kind: 'if',
                cond: x.expr(s.test, ctx).e,
                then: { stmts: thenCtx.out },
                ...(split || s.else.length ? { else: { stmts: elseCtx.out } } : {}),
              }),
              s.source
            )
          );
          const live = [...(left ? [] : [thenCtx]), ...(right ? [] : [elseCtx])];
          if (live.length) mergeLive(ctx, live);
          return !live.length;
        }
        const subject = x.expr(s.value, ctx);
        const on = x.bor(subject);
        const target = x.pathOf(s.value, ctx);
        if (s.mode === 'presence') {
          const inner = (types.data(subject.t) as { value: ValueType }).value;
          const present = s.cases.find((c) => c.tag === 'present');
          const absent = s.cases.find((c) => c.tag === 'omitted');
          const name = present?.binding ? `local_${++ctx.seq.n}` : undefined;
          const someCtx = fork(ctx, []);
          if (present?.binding) {
            const bound = rPath(name!);
            (someCtx.locals as Map<string, Val>).set(
              present.binding.id,
              types.copy(inner)
                ? { e: { kind: 'unary', op: '*', expr: bound }, t: inner, owned: true }
                : {
                    e:
                      inner === 'text'
                        ? { kind: 'method', on: bound, name: 'as_str', args: [] }
                        : bound,
                    t: inner,
                    owned: false,
                  }
            );
          }
          const noneCtx = fork(ctx, []);
          if (target) {
            setPathTags(someCtx, target, new Set(['present']));
            setPathTags(noneCtx, target, new Set(['omitted']));
          }
          const left = arm(present?.body ?? [], someCtx);
          const right = arm(absent?.body ?? [], noneCtx);
          ctx.out.push(
            withRustOrigin(
              exprStmt({
                kind: 'match',
                on,
                arms: [
                  {
                    pat: {
                      kind: 'tupleStruct',
                      path: path('Some'),
                      items: [name ? rIdent(name) : { kind: 'wild' }],
                    },
                    body: { kind: 'block', block: { stmts: someCtx.out } },
                  },
                  {
                    pat: { kind: 'path', path: path('None') },
                    body: { kind: 'block', block: { stmts: noneCtx.out } },
                  },
                ],
              }),
              s.source
            )
          );
          const live = [...(left ? [] : [someCtx]), ...(right ? [] : [noneCtx])];
          if (live.length) mergeLive(ctx, live);
          return !live.length;
        }
        const di = types.index(subject.t);
        const dt = types.ir.types[di] as Extract<
          (typeof types.ir.types)[number],
          { kind: 'tagged' }
        >;
        const live: RustFlowContext[] = [];
        const arms: Arm[] = s.cases.map((c) => {
          const j = dt.cases.findIndex((d) => d.tag === c.tag);
          const name = `arm_${++ctx.seq.n}`;
          const armCtx = fork(ctx, []);
          if (c.binding)
            (armCtx.locals as Map<string, Val>).set(c.binding.id, {
              e: rPath(name),
              t: dt.cases[j]!.payload,
              owned: false,
            });
          if (target) setPathTags(armCtx, target, new Set([c.tag]), rPath(name));
          if (!arm(c.body, armCtx)) live.push(armCtx);
          return {
            pat: {
              kind: 'tupleStruct',
              path: path(`${types.names[di]}::Case${j}`),
              items: [rIdent(name)],
            },
            body: { kind: 'block', block: { stmts: armCtx.out } },
          };
        });
        if (s.cases.length < dt.cases.length) {
          const wildCtx = fork(ctx, []);
          if (target) {
            const handled = new Set(s.cases.map((c) => c.tag));
            const current = ctx.tags?.get(target.key)?.tags ?? new Set(dt.cases.map((d) => d.tag));
            const unmatched = new Set([...current].filter((tag) => !handled.has(tag)));
            setPathTags(wildCtx, target, unmatched);
          }
          if (!arm([], wildCtx)) live.push(wildCtx);
          arms.push({
            pat: { kind: 'wild' },
            body: { kind: 'block', block: { stmts: wildCtx.out } },
          });
        }
        ctx.out.push(withRustOrigin(exprStmt({ kind: 'match', on, arms }), s.source));
        if (live.length) mergeLive(ctx, live);
        return !live.length;
      },
      ...(initial.mode === 'task' && host.task
        ? {
            task: {
              plan: facts.task!,
              join: (next, ctx, _outer, emitJoin, branch) => {
                const task = host.task!;
                const name = `__pui_task_${task.fnIndex}_join_${task.nextSegId()}`;
                const captures: RustTaskCapture[] = next.locals.flatMap((id): RustTaskCapture[] => {
                  const local = ctx.locals.get(id);
                  if (local) return [{ kind: 'local', id, type: local.t }];
                  const slot = ctx.slots.get(id);
                  if (slot) return [{ kind: 'slot', id, operands: slot.operands }];
                  return [];
                });
                const after = narrowAfterBranch(branch, ctx);
                emitTaskSeg(
                  name,
                  captures,
                  undefined,
                  true,
                  { read: ctx.read, narrowed: after.narrowed, tags: after.tags },
                  emitJoin
                );
                return { name, captures };
              },
              suspend: (s, next, ctx, _join, resume) => {
                const task = host.task!;
                const argPaths = s.args.map((a, k) => {
                  const name = `ext_arg_${++ctx.seq.n}_${k}`;
                  ctx.out.push({
                    kind: 'let',
                    pat: rIdent(name),
                    init: x.own(x.expr(a, ctx, true), task.externParams(s.extern)[k]!),
                  });
                  return rPath(name);
                });
                type CarryItem = {
                  cap: RustTaskCapture;
                  varName: string;
                  borrowed: boolean;
                  init: Expr;
                };
                const carries: CarryItem[] = next.locals.flatMap((id): CarryItem[] => {
                  const local = ctx.locals.get(id);
                  if (local) {
                    return [
                      {
                        cap: { kind: 'local', id, type: local.t },
                        varName: `carry_${++ctx.seq.n}`,
                        borrowed: !local.owned,
                        init: x.own(local, local.t),
                      },
                    ];
                  }
                  const slot = ctx.slots.get(id);
                  if (slot) {
                    return [
                      {
                        cap: { kind: 'slot', id, operands: slot.operands },
                        varName: `carry_${++ctx.seq.n}`,
                        borrowed: false,
                        init: rPath(slot.name),
                      },
                    ];
                  }
                  return [];
                });
                // Clone borrowed pattern bindings before moving any owned local they borrow from (Rust E0505).
                for (const item of carries) {
                  if (item.borrowed)
                    ctx.out.push({
                      kind: 'let',
                      pat: rIdent(item.varName),
                      type: captureType(item.cap),
                      init: item.init,
                    });
                }
                for (const item of carries) {
                  if (!item.borrowed)
                    ctx.out.push({
                      kind: 'let',
                      pat: rIdent(item.varName),
                      type: captureType(item.cap),
                      init: item.init,
                    });
                }
                const sid = task.nextSegId();
                const sm = `__pui_task_${task.fnIndex}_seg_${sid}`;
                const awaited = s.binding
                  ? { id: s.binding.id, name: `aw_${sid}`, type: s.binding.type }
                  : undefined;
                ctx.out.push(
                  withRustOrigin(
                    returnStmt(
                      task.awaiting(
                        s.extern,
                        argPaths,
                        sm,
                        carries.map((c) => c.varName),
                        awaited?.name
                      )
                    ),
                    s.source,
                    s.binding?.name
                  )
                );
                emitTaskSeg(
                  sm,
                  carries.map((c) => c.cap),
                  awaited,
                  false,
                  { read: ctx.read, narrowed: ctx.narrowed, tags: ctx.tags },
                  resume
                );
              },
              finish: (ctx, join) => {
                const task = host.task!;
                if (!join) {
                  ctx.out.push(returnStmt(task.complete()));
                  return;
                }
                // Clone borrowed pattern bindings before moving any owned local they borrow from (Rust E0505).
                const resolved = join.captures.map((cap): Expr => {
                  if (cap.kind === 'slot') return rPath(ctx.slots.get(cap.id)!.name);
                  const local = ctx.locals.get(cap.id)!;
                  if (local.owned) return x.own(local, local.t);
                  const name = `join_arg_${++ctx.seq.n}`;
                  ctx.out.push({
                    kind: 'let',
                    pat: rIdent(name),
                    type: captureType(cap),
                    init: x.own(local, local.t),
                  });
                  return rPath(name);
                });
                // Detach pending values before borrowing self for the join call.
                for (const w of task.writtenFields) {
                  const name = `join_write_${++ctx.seq.n}`;
                  ctx.out.push({
                    kind: 'let',
                    pat: rIdent(name),
                    init: rMethod(rPath(`pending_${w.index}`), 'finish'),
                  });
                  resolved.push(rPath(name));
                }
                ctx.out.push(returnStmt(task.callJoin(join.name, resolved)));
              },
            },
          }
        : {}),
    });

  /** Statements of a behavior body and whether every path ends it. */
  const lower = (
    body: readonly IrStmt[],
    mode: FlowMode,
    env: Omit<RustEnv, 'lastUse'>
  ): { stmts: Stmt[]; terminal: boolean } => {
    const out: Stmt[] = [];
    const terminal = run(body, {
      ...env,
      locals: new Map(env.locals),
      narrowed: new Map(env.narrowed),
      tags: new Map<string, NarrowedTags>(env.tags),
      discriminants: new Map<string, RustPath>(env.discriminants),
      lastUse: facts.lastUse,
      mode,
      ...(mode === 'pure' ? {} : { fail: failAs(mode) }),
      out,
      seq: { n: 0 },
      labels: new Map(),
      slots: new Map(),
    });
    return { stmts: out, terminal };
  };
  lower.taskEntry = (
    name: string,
    captures: readonly RustTaskCapture[],
    body: readonly IrStmt[],
    read: RustEnv['read']
  ): void => {
    emitTaskSeg(name, captures, undefined, false, { read, narrowed: new Map() }, (segCtx) => {
      run(body, segCtx);
    });
  };
  return lower;
}
