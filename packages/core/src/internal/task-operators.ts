export interface TaskYield {
  readonly kind: 'await';
  readonly promise: Promise<unknown>;
}

export interface TaskExecution {
  suspend(operand: unknown): TaskYield;
}

type Factory<F extends object> = (execution: TaskExecution) => F;
const factories = new WeakSet<object>();

/**
 * The Adapter registers a factory without running it. Only an admitted
 * invocation supplies an execution. Core never treats an async function as an
 * owned task because native Promise reactions cannot identify the task's own
 * continuation from an unrelated observer.
 */
export const taskOperators = /* @__PURE__ */ Object.freeze({
  body<F extends object>(factory: Factory<F>): Factory<F> {
    factories.add(factory);
    return factory;
  },
  suspend(execution: TaskExecution, operand: unknown): TaskYield {
    return execution.suspend(operand);
  },
  /** Run a lowered helper. A throw becomes a rejection, so the caller's `await` still commits first. */
  *delegate(
    helper: Generator<TaskYield, unknown, unknown>
  ): Generator<TaskYield, unknown, unknown> {
    try {
      return yield* helper;
    } catch (error) {
      return Promise.reject(error);
    }
  },
});

export function isTaskFactory<F extends object>(body: object): body is Factory<F> {
  return factories.has(body);
}
