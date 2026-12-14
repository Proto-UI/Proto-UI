/** Dart control flow over the middle end's already resolved segments. */
import type { Binding, Expr, Stmt } from '../ir.ts';
import type { TaskPlan } from '../middle.ts';
import { CodeWriter, NameAllocator } from './code-writer.ts';
import { emitFlow } from './shared-flow.ts';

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
    split: boolean,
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
  return emitFlow<Env, NameAllocator>(
    statements,
    writer,
    scope,
    env,
    {
      expression: operations.expression,
      bind: operations.bind,
      declare: (_statement, value, name) => {
        // Isolated `_` declarations also work for consumers whose Dart language version predates wildcards.
        writer.line(name === '_' ? `{ final _ = ${value}; }` : `final ${name} = ${value};`);
      },
      ret: (statement, current) => {
        if (task) {
          writer.line(task.complete(statement.value, current));
          writer.line('return;');
        } else {
          writer.line(
            statement.value
              ? `return ${operations.expression(statement.value, current)};`
              : 'return;'
          );
        }
      },
      leaf: operations.leaf,
      scope: operations.scope,
      splitOf: (statement) => task?.plan.splits.get(statement),
      beginSplit: (next, current, localScope, _writer, body) => {
        const name = localScope.take('continueTask');
        const joinScope = localScope.scope();
        const continuation = task!.join(name, current, joinScope);
        writer.block(continuation.header, () => {
          const joinEnv = task!.helpers(continuation.env, joinScope, writer);
          body(next.body, joinEnv, joinScope);
        });
        return name;
      },
      branch: operations.branch,
      finish: (current, _writer, armJoin) => {
        writer.line(
          armJoin ? task!.callJoin(armJoin, current) : task!.complete(undefined, current)
        );
        writer.line('return;');
      },
      terminal: (statement) =>
        statement.kind === 'return' || statement.kind === 'fail' || statement.kind === 'exit',
      task: task ? { plan: task.plan, await: task.await } : undefined,
    },
    tail,
    join
  );
}
