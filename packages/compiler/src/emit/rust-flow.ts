/**
 * Rust statements over the shared checked traversal (`emitFlow`) for pure helpers,
 * directly committed actions and owned tasks.
 */
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import { numberBits, type Stmt as IrStmt, type ValueType } from '../ir.ts';
import type { BehaviorFacts } from '../middle.ts';
import { copyRustOrigin, path, type Block, type Expr, type Stmt, type Type } from './rust-ast.ts';
import { emitFlow } from './flow.ts';
import {
  rNumber,
  type NarrowedTags,
  type RustEnv,
  type RustExprs,
  type RustPath,
  type Val,
} from './rust-expr.ts';
import { rBin, rBool, rCall, rDeref, rIdent, rMethod, rPath, type RustTypes } from './rust-data.ts';
import { finishTaskFlow, joinTaskFlow, suspendTaskAwait } from './rust-flow/continuations.ts';
import { createFlowNarrowing } from './rust-flow/narrowing.ts';
import { lowerFlowBranch } from './rust-flow/branches.ts';
import { emitTaskSegment } from './rust-flow/tasks.ts';
import { lowerFlowLeaf } from './rust-flow/leaf.ts';
import { lowerFlowScope } from './rust-flow/scope.ts';
import type {
  FlowLoweringDeps,
  RustFlowContext,
  RustFnInfo,
  RustTaskCapture,
  RustTaskJoin,
} from './rust-flow/types.ts';

/** `lookup`: a pure helper that looks up parts, so it can fail. */
export type FlowMode = 'pure' | 'lookup' | 'direct' | 'value' | 'task';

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
  /** Deliver a command to another part of a family after commit. Each argument is read at its
   * parameter type and bound to a fresh name before the command takes it. */
  callPart?(
    part: Val,
    op: string,
    action: string,
    args: readonly ((type: ValueType) => Expr)[],
    fresh: () => string,
    /** The action that takes the answer of a request. */
    reply?: string
  ): Stmt[];
  /** Deliver a committed capability call after commit. */
  capEffect?(cap: string, op: string, args: readonly Expr[]): Stmt;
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
    if (mode === 'lookup') return rCall(failed ? 'Err' : 'Ok', [value!]);
    if (mode === 'task') return failed ? host.task!.fail(value!) : host.task!.complete(value);
    if (mode === 'value')
      return rCall(`p::ValueCompletion::${failed ? 'Failed' : 'Committed'}`, [
        value ?? { kind: 'tuple', items: [] },
      ]);
    return failed ? host.failed(value!) : host.committed();
  };
  const failAs = (mode: FlowMode) => (reason: string, source: IrStmt['source']) =>
    outcome(mode, host.failure(reason, source), true);
  const foundAs =
    (mode: FlowMode) =>
    (result: Expr): Expr =>
      mode === 'lookup'
        ? { kind: 'try', expr: result }
        : {
            kind: 'match',
            on: result,
            arms: [
              {
                pat: { kind: 'tupleStruct', path: path('Ok'), items: [rIdent('found')] },
                body: rPath('found'),
              },
              {
                pat: { kind: 'tupleStruct', path: path('Err'), items: [rIdent('failure')] },
                body: { kind: 'return', value: outcome(mode, rPath('failure'), true) },
              },
            ],
          };
  const captureType = (cap: RustTaskCapture): Type =>
    cap.kind === 'local'
      ? types.type(cap.type)
      : {
          kind: 'path',
          path: path('Option', [{ kind: 'tuple', items: cap.operands.map((t) => types.type(t)) }]),
        };
  const { fork, setPathTags, mergeLive, narrowAfterBranch } = createFlowNarrowing(types, x);
  const scopeExits = new Map<string, RustFlowContext[]>();
  const emitTaskSeg = (
    name: string,
    captures: readonly RustTaskCapture[],
    awaited: RustTaskSegment['awaited'],
    carryState: boolean,
    inherited: { read: RustEnv['read']; tags?: RustEnv['tags'] },
    emitSegment: (ctx: RustFlowContext) => void
  ): void =>
    emitTaskSegment(name, captures, awaited, carryState, inherited, emitSegment, {
      host,
      facts,
      failAs,
      foundAs,
      finishBlock,
    });
  const deps: FlowLoweringDeps = {
    types,
    x,
    host,
    fn,
    result,
    outcome,
    scopeExits,
    fork,
    setPathTags,
    mergeLive,
    narrowAfterBranch,
    captureType,
    rustNumberInvalid,
    rustNumberListInvalid,
    emitTaskSeg,
  };
  const run = (stmts: readonly IrStmt[], initial: RustFlowContext): boolean =>
    emitFlow<RustFlowContext, RustTaskJoin>(stmts, initial, {
      leaf: (s, ctx) => lowerFlowLeaf(s, ctx, deps),
      scope: (s, ctx, body) => lowerFlowScope(s, ctx, body, deps),
      branch: (s, ctx, split, _join, arm) => lowerFlowBranch(s, ctx, split, arm, deps),
      ...(initial.mode === 'task' && host.task
        ? {
            task: {
              plan: facts.task!,
              join: (next, ctx, _outer, emitJoin, branch) =>
                joinTaskFlow(next, ctx, emitJoin, branch, deps),
              suspend: (s, next, ctx, _join, resume) =>
                suspendTaskAwait(s, next, ctx, resume, deps),
              finish: (ctx, join) => finishTaskFlow(ctx, join, deps),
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
      tags: new Map<string, NarrowedTags>(env.tags),
      discriminants: new Map<string, RustPath>(env.discriminants),
      lastUse: facts.lastUse,
      mode,
      ...(mode === 'pure' ? {} : { fail: failAs(mode), found: foundAs(mode) }),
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
    emitTaskSeg(name, captures, undefined, false, { read }, (segCtx) => {
      run(body, segCtx);
    });
  };
  return lower;
}
