import type { ActionContext, Handle, Operation } from './authoring-types.ts';
import type { ExternBinding, TaskGroup } from './authoring-task.ts';

type Implementations<A extends readonly unknown[], R> = {
  action: (run: ActionContext, ...args: A) => R;
  task: TaskGroup<A, R>;
  extern: ExternBinding<A, R>;
};

// The handle alone fixes the tuple and result. Keep the single heterogeneous
// lookup here. No callable, signature or brand is added to a frozen handle.
export function bindings<K extends keyof Implementations<[], void>, Common extends object>(
  kind: K,
  entries: Map<Handle<K>, Common> | WeakMap<Handle<K>, Common>
) {
  return {
    set<A extends readonly unknown[], R>(
      key: Operation<K, A, R>,
      value: NoInfer<Implementations<A, R>[K]> & Common
    ) {
      entries.set(key, value);
    },
    get<A extends readonly unknown[], R>(key: Operation<K, A, R>): Implementations<A, R>[K] {
      const value: object | undefined = entries.get(key);
      if (!value) throw new TypeError(`[Authoring] foreign ${kind}`);
      return value as Implementations<A, R>[K];
    },
  };
}
