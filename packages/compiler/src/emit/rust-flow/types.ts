/** Shared internal flow contexts and lowering dependency contracts for Rust flow. */
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import type { ValueType } from '../../ir.ts';
import type { FlowBranch, FlowOperations } from '../flow.ts';
import type { Expr, Stmt, Type } from '../rust-ast.ts';
import type { RustEnv, RustExprs, RustPath } from '../rust-expr.ts';
import type { RustTypes } from '../rust-data.ts';
import type { FlowMode, RustFlowHost, RustTaskSegment } from '../rust-flow.ts';

export type RustTaskCapture =
  | { kind: 'local'; id: string; type: ValueType }
  | { kind: 'slot'; id: string; operands: readonly ValueType[] };

export interface RustTaskJoin {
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

export interface RustFnInfo {
  phase: string;
  params: readonly ValueType[];
}

export type FlowLeafStmt = Parameters<FlowOperations<RustFlowContext, RustTaskJoin>['leaf']>[0];
export type FlowScopeBody = Parameters<FlowOperations<RustFlowContext, RustTaskJoin>['scope']>[2];
export type FlowArmBody = Parameters<FlowOperations<RustFlowContext, RustTaskJoin>['branch']>[4];
export type TaskFlowCallbacks = Omit<
  NonNullable<FlowOperations<RustFlowContext, RustTaskJoin>['task']>,
  'plan'
>;

export interface FlowLoweringDeps {
  types: RustTypes;
  x: RustExprs;
  host: RustFlowHost;
  fn: (id: string) => RustFnInfo;
  result: ValueType;
  outcome: (mode: FlowMode, value: Expr | undefined, failed?: boolean) => Expr;
  scopeExits: Map<string, RustFlowContext[]>;
  fork: (ctx: RustFlowContext, out: Stmt[], extra?: Partial<RustFlowContext>) => RustFlowContext;
  setPathTags: (
    ctx: RustFlowContext,
    target: RustPath,
    tags: ReadonlySet<string>,
    payload?: Expr
  ) => void;
  mergeLive: (ctx: RustFlowContext, live: readonly RustFlowContext[]) => void;
  narrowAfterBranch: (s: FlowBranch, ctx: RustFlowContext) => RustEnv['tags'];
  captureType: (cap: RustTaskCapture) => Type;
  rustNumberInvalid: (val: Expr, spec: NumberConstraints) => Expr;
  rustNumberListInvalid: (list: Expr, spec: NumberListConstraints) => Expr;
  emitTaskSeg: (
    name: string,
    captures: readonly RustTaskCapture[],
    awaited: RustTaskSegment['awaited'],
    carryState: boolean,
    inherited: { read: RustEnv['read']; tags?: RustEnv['tags'] },
    emitSegment: (ctx: RustFlowContext) => void
  ) => void;
}
