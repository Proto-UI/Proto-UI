/** Structural emission over checked statements. Language adapters spell operations;
 * only this traversal chooses the planned suspension and join continuations. */
import type { Stmt } from '../ir.ts';
import type { TaskContinuation, TaskPlan } from '../middle.ts';
import { reject } from '../targets/validate.ts';

export type FlowBranch = Extract<Stmt, { kind: 'if' | 'match' }>;
export type FlowScope = Extract<Stmt, { kind: 'scope' }>;
export type FlowAwait = Extract<Stmt, { kind: 'await' }>;
export type FlowLeaf = Exclude<Stmt, FlowBranch | FlowScope>;
type Body<C> = (statements: readonly Stmt[], context: C) => boolean;

export interface FlowOperations<C, J> {
  leaf(statement: FlowLeaf, context: C): void;
  scope(statement: FlowScope, context: C, body: Body<C>): boolean;
  branch(
    statement: FlowBranch,
    context: C,
    split: boolean,
    join: J | undefined,
    arm: Body<C>
  ): boolean;
  task?: {
    plan: TaskPlan;
    join(
      continuation: TaskContinuation,
      context: C,
      outer: J | undefined,
      body: (context: C) => void,
      statement: FlowBranch
    ): J;
    suspend(
      statement: FlowAwait,
      continuation: TaskContinuation,
      context: C,
      join: J | undefined,
      body: (context: C) => void
    ): void;
    finish(context: C, join: J | undefined): void;
  };
}

/** Walk existing HIR; no source strings, target IDs or new control-flow representation. */
export function emitFlow<C, J>(
  statements: readonly Stmt[],
  context: C,
  ops: FlowOperations<C, J>,
  tail = Boolean(ops.task),
  join?: J
): boolean {
  const task = ops.task;
  for (const statement of statements) {
    if (statement.kind === 'scope') {
      if (ops.scope(statement, context, (body, inner) => emitFlow(body, inner, ops, false, join)))
        return true;
    } else if (statement.kind === 'await' && task) {
      const continuation = task.plan.resumes.get(statement);
      if (!continuation) reject('ir-shape', statement.source, 'Await has no checked continuation.');
      task.suspend(statement, continuation, context, join, (inner) =>
        emitFlow(continuation.body, inner, ops, true, join)
      );
      return true;
    } else if (statement.kind === 'if' || statement.kind === 'match') {
      const next = task?.plan.splits.get(statement);
      const split = next !== undefined;
      const armJoin = next
        ? task!.join(
            next,
            context,
            join,
            (inner) => emitFlow(next.body, inner, ops, true, join),
            statement
          )
        : join;
      const terminal = ops.branch(statement, context, split, armJoin, (arm, inner) =>
        emitFlow(arm, inner, ops, split, armJoin)
      );
      if (split || terminal) return true;
    } else {
      ops.leaf(statement, context);
      if (statement.kind === 'return' || statement.kind === 'fail' || statement.kind === 'exit')
        return true;
    }
  }
  if (tail) task!.finish(context, join);
  return tail;
}
