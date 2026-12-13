export interface TaskYield {
  readonly kind: 'await';
  readonly promise: Promise<unknown>;
}

export interface TaskExecution {
  suspend(operand: unknown): TaskYield;
  leave(): void;
}

type Factory<F extends object> = (execution: TaskExecution) => F;
const factories = new WeakMap<object, Factory<object>>();

/**
 * The Adapter source transform registers a generator body under the callable
 * passed to `def.task`. Core never treats an ordinary async function as an
 * owned task because native Promise reactions cannot identify the task's own
 * continuation from an unrelated observer.
 */
export const taskOperators = Object.freeze({
  body<F extends object>(factory: Factory<F>): F {
    const body = factory(undefined as unknown as TaskExecution);
    factories.set(body, factory as Factory<object>);
    return body;
  },
  suspend(execution: TaskExecution, operand: unknown): TaskYield {
    return execution.suspend(operand);
  },
  leave(execution: TaskExecution): void {
    execution.leave();
  },
});

export function taskFactory<F extends object>(body: F): Factory<F> | undefined {
  return factories.get(body) as Factory<F> | undefined;
}
