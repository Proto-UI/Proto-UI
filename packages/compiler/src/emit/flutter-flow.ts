/** Dart control flow over the middle end's already resolved segments. */
import type { Binding, Expr, Stmt } from '../ir.ts';
import type { TaskPlan } from '../middle.ts';
import { CodeWriter, NameAllocator } from './code-writer.ts';

type Branch = Extract<Stmt, { kind: 'if' | 'match' }>;
type Await = Extract<Stmt, { kind: 'await' }>;
type Scope = Extract<Stmt, { kind: 'scope' }>;

export interface DartTaskFlow<Env> {
  readonly plan: TaskPlan;
  readonly complete: (value: Expr | undefined, env: Env) => string;
  readonly join: (name: string, env: Env, scope: NameAllocator) => { header: string; env: Env };
  readonly callJoin: (name: string, env: Env) => string;
  readonly helpers: (env: Env, scope: NameAllocator, writer: CodeWriter) => Env;
  readonly await: (
    statement: Await,
    continuation: readonly Stmt[],
    env: Env,
    scope: NameAllocator,
    writer: CodeWriter,
    resume: (env: Env, scope: NameAllocator) => void
  ) => void;
}

export interface DartFlow<Env> {
  readonly expression: (value: Expr, env: Env) => string;
  readonly bind: (binding: Binding, env: Env, scope: NameAllocator) => string;
  readonly leaf: (statement: Stmt, env: Env, scope: NameAllocator) => void;
  readonly scope: (
    statement: Scope,
    env: Env,
    scope: NameAllocator,
    body: (statements: readonly Stmt[], env: Env, scope: NameAllocator) => boolean
  ) => boolean;
  readonly branch: (
    statement: Branch,
    env: Env,
    scope: NameAllocator,
    arm: (body: readonly Stmt[], env: Env, scope: NameAllocator) => boolean
  ) => boolean;
  readonly task?: DartTaskFlow<Env>;
}

/** Await continuations receive a fresh view. Joins take the current segment's scalar writes. */
export function emitDartFlow<Env>(
  statements: readonly Stmt[],
  writer: CodeWriter,
  scope: NameAllocator,
  env: Env,
  operations: DartFlow<Env>,
  tail = Boolean(operations.task),
  join?: string
): boolean {
  const task = operations.task;
  const finish = (current: Env) => {
    writer.line(join ? task!.callJoin(join, current) : task!.complete(undefined, current));
    writer.line('return;');
  };
  for (let index = 0; index < statements.length; index++) {
    const statement = statements[index]!;
    if (statement.kind === 'let') {
      // Evaluate the initializer in the old environment before introducing its binding.
      const value = operations.expression(statement.value, env);
      const name = operations.bind(statement.binding, env, scope);
      // Isolated `_` declarations also work for consumers whose Dart language version predates wildcards.
      writer.line(name === '_' ? `{ final _ = ${value}; }` : `final ${name} = ${value};`);
    } else if (statement.kind === 'return') {
      if (task) {
        writer.line(task.complete(statement.value, env));
        writer.line('return;');
      } else {
        writer.line(
          statement.value ? `return ${operations.expression(statement.value, env)};` : 'return;'
        );
      }
      return true;
    } else if (statement.kind === 'scope') {
      if (
        operations.scope(statement, env, scope, (body, bodyEnv, bodyScope) =>
          emitDartFlow(body, writer, bodyScope, bodyEnv, operations, false, join)
        )
      )
        return true;
    } else if (statement.kind === 'await' && task) {
      const rest = statements.slice(index + 1);
      task.await(statement, rest, env, scope, writer, (nextEnv, nextScope) => {
        emitDartFlow(rest, writer, nextScope, nextEnv, operations, true, join);
      });
      writer.line('return;');
      return true;
    } else if (statement.kind === 'if' || statement.kind === 'match') {
      const split = Boolean(task?.plan.splits.has(statement));
      const rest = split ? statements.slice(index + 1) : [];
      const armJoin = split && rest.length ? scope.take('continueTask') : join;
      if (split && rest.length) {
        const joinScope = scope.scope();
        const continuation = task!.join(armJoin!, env, joinScope);
        writer.block(continuation.header, () => {
          const joinEnv = task!.helpers(continuation.env, joinScope, writer);
          emitDartFlow(rest, writer, joinScope, joinEnv, operations, true, join);
        });
      }
      const terminal = operations.branch(statement, env, scope, (arm, armEnv, armScope) =>
        emitDartFlow(arm, writer, armScope, armEnv, operations, split, armJoin)
      );
      if (split || terminal) return true;
    } else {
      operations.leaf(statement, env, scope);
      if (statement.kind === 'fail' || statement.kind === 'exit') return true;
    }
  }
  if (tail) finish(env);
  return tail;
}
