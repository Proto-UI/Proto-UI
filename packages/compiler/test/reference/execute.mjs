/** Test-only scheduling of lowered closures. This module never receives expression or statement IR. */
export const compare = (left, right, scalar) => {
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object')
    return scalar(left, right);
  return (
    Array.isArray(left) === Array.isArray(right) &&
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(
      (key) => Object.hasOwn(right, key) && compare(left[key], right[key], scalar)
    )
  );
};
const same = (left, right) => compare(left, right, Object.is);
const transaction = () => ({ writes: new Map(), effects: [] });
export const sync = (iterator) => {
  const result = iterator.next();
  if (!result.done) throw new Error('Reference execution: synchronous behavior suspended');
  return result.value;
};

// Independently lowered owners in one UI domain share ordering, never fields or task groups.
export const createReferenceDomain = () => ({ busy: false, queue: [] });

export function createReferenceFactory(model) {
  return function instantiate({
    domain = createReferenceDomain(),
    props = {},
    context = {},
    listeners = {},
    externs = {},
    clock = globalThis.performance,
  } = {}) {
    let alive = true;
    const { queue } = domain,
      taskRuns = new Map(),
      taskWaiting = new Map();
    const runtime = {
      fields: new Map(),
      props: new Map(
        model.props.map((prop) => [
          prop.id,
          Object.hasOwn(props, prop.id) ? props[prop.id] : prop.default,
        ])
      ),
      context: new Map(Object.entries(context)),
      listeners,
      clock,
      start,
      cancel,
    };
    const evaluate = (fn, execution = { tx: transaction() }) => sync(fn(runtime, execution, []));
    for (const field of model.fields) runtime.fields.set(field.id, evaluate(field.init));
    const observed = model.observers.map((observer) => ({
      ...observer,
      values: observer.watched.map((id) => evaluate(id)),
    }));
    function reserveObservers() {
      for (const observer of observed) {
        const next = observer.watched.map((id) => evaluate(id));
        const changed = next.some((value, index) => !same(value, observer.values[index]));
        observer.values = next;
        if (changed) queue.push(() => action(observer.fn, []));
      }
    }
    function publish(execution) {
      const committed = execution.tx;
      for (const [id, value] of committed.writes) runtime.fields.set(id, value);
      execution.tx = transaction();
      reserveObservers();
      const errors = [];
      for (const effect of committed.effects) {
        if (!alive) {
          errors.push({ code: 'disposed' });
          break;
        }
        try {
          effect();
        } catch (error) {
          errors.push(error);
        }
      }
      return errors;
    }
    function drain() {
      if (domain.busy) return;
      domain.busy = true;
      try {
        while (queue.length) queue.shift()();
      } finally {
        domain.busy = false;
      }
    }
    function enqueue(work) {
      queue.push(work);
      drain();
    }
    function action(fn, args) {
      if (!alive) return { status: 'disposed' };
      const execution = { tx: transaction() };
      let value;
      try {
        value = sync(fn.invoke(runtime, execution, args));
      } catch (error) {
        return { status: 'failed', reason: error.reason ?? error.message, source: error.source };
      }
      const errors = publish(execution);
      const result = errors.length ? { status: 'effect-failed', errors } : { status: 'committed' };
      return fn.returnsValue ? { ...result, value } : result;
    }
    function submit(fn, args) {
      if (!alive) return { status: 'disposed' };
      if (domain.busy) {
        const { promise, resolve, reject } = Promise.withResolvers();
        queue.push(() => {
          try {
            resolve(action(fn, args));
          } catch (error) {
            reject(error);
          }
        });
        return { status: 'queued', completion: promise };
      }
      domain.busy = true;
      try {
        return action(fn, args);
      } finally {
        domain.busy = false;
        drain();
      }
    }
    function cancel(id) {
      for (const run of taskRuns.get(id) ?? []) {
        run.active = false;
        run.controller.abort();
      }
      taskRuns.delete(id);
      taskWaiting.delete(id);
    }
    function start(id, args) {
      const task = model.tasks.get(id);
      if (!task) throw new Error(`Reference execution: undeclared task ${id}`);
      if (!alive) return;
      if (task.policy === 'latest') cancel(id);
      if (task.policy === 'serial' && taskRuns.get(id)?.size) {
        const waiting = taskWaiting.get(id) ?? [];
        waiting.push(args);
        taskWaiting.set(id, waiting);
        return;
      }
      const execution = { tx: transaction() };
      const run = {
        active: true,
        controller: new AbortController(),
        iterator: task.invoke(runtime, execution, args),
        execution,
      };
      const runs = taskRuns.get(id) ?? new Set();
      runs.add(run);
      taskRuns.set(id, runs);
      queue.push(() => advance(id, run));
    }
    function finish(id, run) {
      run.active = false;
      taskRuns.get(id)?.delete(run);
      const next = taskWaiting.get(id)?.shift();
      if (next && alive) start(id, next);
    }
    function advance(id, run, value, rejected = false) {
      if (!alive || !run.active) return;
      let result;
      try {
        result = rejected ? run.iterator.throw(value) : run.iterator.next(value);
      } catch {
        finish(id, run);
        return;
      }
      const errors = publish(run.execution);
      if (!alive || !run.active) return;
      if (result.done || errors.length) {
        finish(id, run);
        return;
      }
      const external = externs[result.value.external];
      if (!external)
        throw new Error(`Reference execution: missing external ${result.value.external}`);
      let pending;
      try {
        pending = external(...result.value.args, run.controller.signal);
      } catch (error) {
        pending = Promise.reject(error);
      }
      Promise.resolve(pending).then(
        (answer) => enqueue(() => advance(id, run, answer)),
        (error) => enqueue(() => advance(id, run, error, true))
      );
    }
    const handle = {};
    for (const item of model.projections)
      Object.defineProperty(handle, item.name, { get: () => evaluate(item.fn) });
    for (const item of model.actions) handle[item.name] = (...args) => submit(item.fn, args);
    return {
      handle,
      updateContext(values) {
        for (const [id, value] of Object.entries(values)) runtime.context.set(id, value);
        reserveObservers();
        drain();
      },
      updateProps(values) {
        for (const [id, value] of Object.entries(values)) runtime.props.set(id, value);
        reserveObservers();
        drain();
      },
      dispose() {
        alive = false;
        for (const id of taskRuns.keys()) cancel(id);
        drain();
      },
    };
  };
}
