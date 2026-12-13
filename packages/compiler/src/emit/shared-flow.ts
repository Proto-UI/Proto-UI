/**
 * Backend-neutral statement walk shared by the GPUI (Rust) and Flutter (Dart) printers.
 *
 * The middle end resolves task continuations once (`TaskPlan.splits` / `TaskPlan.resumes`, see
 * `middle.ts`); every backend used to walk `Stmt[]` itself and re-derive that ordering. This
 * printer owns the walk: declaration order, helper scopes, await/split continuation order and
 * tail completion. A backend supplies only the text of each step through `FlowOps`.
 */
import type { Binding, Expr, Stmt } from '../ir.ts';
import type { TaskPlan } from '../middle.ts';
import type { CodeWriter } from './code-writer.ts';

export type FlowLet = Extract<Stmt, { kind: 'let' }>;
export type FlowReturn = Extract<Stmt, { kind: 'return' }>;
export type FlowScope = Extract<Stmt, { kind: 'scope' }>;
export type FlowAwait = Extract<Stmt, { kind: 'await' }>;
export type FlowBranch = Extract<Stmt, { kind: 'if' | 'match' }>;

/** The middle end's split continuation (`TaskContinuation`, intentionally not exported there). */
export interface FlowContinuation {
  readonly locals: readonly string[];
  readonly body: readonly Stmt[];
}

export interface FlowTask<Env, Scope> {
  readonly plan: TaskPlan;
  /** Emit the suspension at `statement`, its continuation and the trailing return. */
  readonly await: (
    statement: FlowAwait,
    continuation: readonly Stmt[],
    env: Env,
    scope: Scope,
    writer: CodeWriter,
    resume: (env: Env, scope: Scope) => void
  ) => void;
}

export interface FlowOps<Env, Scope> {
  /** Print an expression in `env`. */
  readonly expression: (value: Expr, env: Env) => string;
  /** Allocate the name a `let` introduces and record it in `env`. */
  readonly bind: (binding: Binding, env: Env, scope: Scope) => string;
  /** Print the declaration for an already evaluated initializer. */
  readonly declare: (
    statement: FlowLet,
    value: string,
    name: string,
    env: Env,
    scope: Scope
  ) => void;
  /** Print a `return` for a list without a task plan. */
  readonly ret: (statement: FlowReturn, env: Env, writer: CodeWriter) => void;
  /** Everything the walk does not sequence itself. */
  readonly leaf: (statement: Stmt, env: Env, scope: Scope) => void;
  /** Print a helper scope block. True when the block terminates its list. */
  readonly scope: (
    statement: FlowScope,
    env: Env,
    scope: Scope,
    body: (list: readonly Stmt[], env: Env, scope: Scope) => boolean
  ) => boolean;
  /** Continuation body for a split branch, if the plan records one. */
  readonly splitOf: (
    statement: FlowBranch,
    env: Env
  ) => FlowContinuation | null | undefined;
  /** Print the split's join continuation before its arms; return the name arms forward to. */
  readonly beginSplit: (
    next: FlowContinuation,
    env: Env,
    scope: Scope,
    writer: CodeWriter,
    body: (list: readonly Stmt[], env: Env, scope: Scope) => void
  ) => string;
  /** Print the branch itself. True when no arm falls through. */
  readonly branch: (
    statement: FlowBranch,
    env: Env,
    scope: Scope,
    split: boolean,
    arm: (list: readonly Stmt[], env: Env, scope: Scope) => boolean
  ) => boolean;
  /** Resume the enclosing join or complete the task when a list falls off its end. */
  readonly finish: (env: Env, writer: CodeWriter, join: string | undefined) => void;
  /** True when a statement ends its list, so no tail completion follows. */
  readonly terminal: (statement: Stmt, env: Env) => boolean;
  readonly task?: FlowTask<Env, Scope>;
}

export function emitFlow<Env, Scope>(
  statements: readonly Stmt[],
  writer: CodeWriter,
  scope: Scope,
  env: Env,
  operations: FlowOps<Env, Scope>,
  tail = Boolean(operations.task),
  join?: string
): boolean {
  const walk = (
    list: readonly Stmt[],
    current: Env,
    localScope: Scope,
    listTail: boolean,
    listJoin?: string
  ): boolean => {
    for (let index = 0; index < list.length; index++) {
      const statement = list[index]!;
      if (statement.kind === 'let') {
        // Evaluate the initializer before the binding exists.
        const value = operations.expression(statement.value, current);
        const name = operations.bind(statement.binding, current, localScope);
        operations.declare(statement, value, name, current, localScope);
      } else if (statement.kind === 'return') {
        operations.ret(statement, current, writer);
        if (operations.terminal(statement, current)) return true;
      } else if (statement.kind === 'scope') {
        if (
          operations.scope(statement, current, localScope, (body, bodyEnv, bodyScope) =>
            walk(body, bodyEnv, bodyScope, false, listJoin)
          )
        )
          return true;
      } else if (statement.kind === 'await' && operations.task) {
        const rest = operations.task.plan.resumes.get(statement)!.body;
        operations.task.await(statement, rest, current, localScope, writer, (nextEnv, nextScope) => {
          walk(rest, nextEnv, nextScope, true, listJoin);
        });
        return true;
      } else if (statement.kind === 'if' || statement.kind === 'match') {
        const next = operations.splitOf(statement, current);
        const split = next !== undefined;
        let armJoin = listJoin;
        if (next) {
          armJoin = operations.beginSplit(
            next,
            current,
            localScope,
            writer,
            (body, bodyEnv, bodyScope) => walk(body, bodyEnv, bodyScope, true, listJoin)
          );
        }
        const terminal = operations.branch(
          statement,
          current,
          localScope,
          split,
          (arm, armEnv, armScope) => walk(arm, armEnv, armScope, split, armJoin)
        );
        if (split || terminal) return true;
      } else {
        operations.leaf(statement, current, localScope);
        if (operations.terminal(statement, current)) return true;
      }
    }
    if (listTail) operations.finish(current, writer, listJoin);
    return listTail;
  };
  return walk(statements, env, scope, tail, join);
}
