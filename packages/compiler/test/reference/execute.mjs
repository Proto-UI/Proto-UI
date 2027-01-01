/** Test-only scheduling of lowered closures. This module never receives expression or statement IR. */
export class ReferenceFailure extends Error {
  constructor(reason, source) {
    super(reason);
    this.reason = reason;
    this.source = source;
  }
}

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
const presence = (value) =>
  value === undefined ? { kind: 'omitted' } : { kind: 'present', value };
const validScalarText = (v) => typeof v === 'string' && !/[\uD800-\uDFFF]/u.test(v);
const numberConstraintOk = (v, c) => {
  if (!c) return true;
  if (c.integer && !Number.isInteger(v)) return false;
  if (c.min !== undefined && v < c.min) return false;
  if (c.max !== undefined && v > c.max) return false;
  if (c.step !== undefined) {
    const base = c.stepBase ?? c.min ?? 0;
    const aligned = base + Math.round((v - base) / c.step) * c.step;
    const tol = Math.max(1e-9 * Math.abs(c.step), 1e-12 * Math.max(1, Math.abs(v), Math.abs(base)));
    if (Math.abs(v - aligned) > tol) return false;
  }
  return true;
};
const resolveFallbackProp = (prop, present, raw, previous) => {
  if (!present) return prop.default;
  const retained = previous !== undefined ? previous : prop.default;
  if (raw === null || raw === undefined) return retained;
  if (prop.kind === 'enum') {
    return validScalarText(raw) && prop.options.includes(raw) ? raw : retained;
  }
  if (prop.kind === 'bool') return typeof raw === 'boolean' ? raw : retained;
  if (prop.kind === 'text') return validScalarText(raw) ? raw : retained;
  if (prop.kind === 'number') {
    return typeof raw === 'number' &&
      Number.isFinite(raw) &&
      numberConstraintOk(raw, prop.constraints)
      ? raw
      : retained;
  }
  if (prop.kind === 'text-list') {
    if (!Array.isArray(raw)) return retained;
    const items = Array.from(raw);
    return items.every(validScalarText) ? Object.freeze(items) : retained;
  }
  if (prop.kind === 'number-list') {
    if (!Array.isArray(raw)) return retained;
    const c = prop.constraints;
    if (c?.minLength !== undefined && raw.length < c.minLength) return retained;
    if (c?.maxLength !== undefined && raw.length > c.maxLength) return retained;
    const out = [];
    const seen = c?.unique ? new Set() : undefined;
    for (let i = 0; i < raw.length; i++) {
      const item = Object.hasOwn(raw, i) ? raw[i] : undefined;
      if (typeof item !== 'number' || !Number.isFinite(item) || !numberConstraintOk(item, c)) {
        return retained;
      }
      if (i > 0) {
        if (c?.sorted === 'asc' && out[i - 1] > item) return retained;
        if (c?.sorted === 'desc' && out[i - 1] < item) return retained;
      }
      if (seen) {
        const key = item === 0 ? 0 : item;
        if (seen.has(key)) return retained;
        seen.add(key);
      }
      out.push(item);
    }
    return Object.freeze(out);
  }
  if (prop.kind === 'record') {
    if (typeof raw !== 'object' || Array.isArray(raw)) return retained;
    const type = { text: 'string', bool: 'boolean', number: 'number' };
    const fits = prop.fields.every((field) =>
      Object.hasOwn(raw, field.name)
        ? typeof raw[field.name] === type[field.type]
        : field.optional === true
    );
    const known = Object.keys(raw).every((key) => prop.fields.some(({ name }) => name === key));
    return fits && known ? Object.freeze({ ...raw }) : retained;
  }
  return retained;
};
const resolveOptionalFallback = (prop, present, raw, previous) => {
  const last = previous?.kind === 'present' ? previous.value : undefined;
  const value = resolveFallbackProp(prop, present, raw, last);
  return value === undefined ? { kind: 'omitted' } : { kind: 'present', value };
};
const recoverProp = (prop, ...input) =>
  (prop.optional ? resolveOptionalFallback : resolveFallbackProp)(prop, ...input);
const transaction = () => ({ writes: new Map(), effects: [] });
export const sync = (iterator) => {
  const result = iterator.next();
  if (!result.done) throw new Error('Reference execution: synchronous behavior suspended');
  return result.value;
};

// Independently lowered owners in one UI domain share ordering, never fields or task groups.
export const createReferenceDomain = () => ({ busy: false, queue: [] });

export function createReferenceFactory(root) {
  return function instantiate({
    domain = createReferenceDomain(),
    props = {},
    context = {},
    listeners = {},
    externs = {},
    clock = globalThis.performance,
  } = {}) {
    const inputs = new Map();
    for (const prop of root.props) {
      if (prop.empty === 'fallback') {
        inputs.set(
          prop.id,
          recoverProp(prop, Object.hasOwn(props, prop.id), props[prop.id], undefined)
        );
        continue;
      }
      const value = Object.hasOwn(props, prop.id) ? props[prop.id] : prop.default;
      const optional = root.optional.has(prop.id);
      if (optional ? value === null : value === undefined)
        throw new TypeError(`Missing reference input ${prop.name}`);
      inputs.set(prop.id, optional ? presence(value) : value);
    }
    // Root visibility gates input for the whole tree without detaching views or replacing leases.
    const host = { domain, externs, clock, hidden: false };
    return createOwner(root, host, listeners, inputs, new Map(Object.entries(context))).mount();
  };

  function requireContext(model, inherited) {
    for (const required of model.required) {
      if (!inherited.has(required.key) || inherited.get(required.key) == null)
        throw Object.assign(new Error(`Missing Context provider for ${required.origin}`), {
          code: 'missing-provider',
          ...required,
        });
    }
  }

  function createOwner(model, host, listeners, inputs, inherited) {
    requireContext(model, inherited);
    const { domain, externs, clock } = host;
    let alive = true,
      initialized = false,
      closing = false,
      children = new Map();
    let parentAttached = true,
      input,
      contextSource;
    const withdrawn = () => ({ status: alive && !closing ? 'detached' : 'disposed' });
    const { queue } = domain,
      taskRuns = new Map(),
      taskWaiting = new Map();
    const runtime = {
      fields: new Map(),
      props: inputs,
      context: inherited,
      listeners,
      clock,
      start,
      cancel,
    };
    const committedView = { tx: transaction() };
    const evaluate = (fn, args = []) => sync(fn(runtime, committedView, args));
    for (const field of model.fields) {
      const owned = field.owner === undefined ? undefined : inputs.get(field.owner);
      runtime.fields.set(field.id, owned?.kind === 'present' ? owned.value : evaluate(field.init));
    }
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
    // Resolve the whole affected subtree before exposing changes or withdrawing any owner.
    // Only the writing owner may see its pending fields. Child binding IDs are local.
    function prepare(batch, props, context, execution = committedView, attached = parentAttached) {
      if (initialized) requireContext(model, context);
      let next = children;
      const preview = { ...runtime, props, context };
      const read = (fn) => sync(fn(preview, execution, []));
      const mounted = attached && (!model.present || read(model.present));
      batch.install.push(() => {
        runtime.props = props;
        runtime.context = context;
        children = next;
        parentAttached = attached;
        if (mounted && !input) {
          input = function deliver(event, options) {
            return dispatch(deliver, event, options);
          };
        } else if (!mounted) endView(batch.withdraw);
        if (initialized) reserveObservers();
        else {
          initialized = true;
          for (const fn of model.created) {
            batch.created.push(() => {
              if (!alive) return;
              const result = action(fn, []);
              if (result.status !== 'committed')
                throw Object.assign(new Error('Reference creation action failed'), { result });
            });
          }
        }
      });
      if (!model.children.length) return;
      const scope = model.provides.size ? new Map(context) : context;
      for (const [key, fn] of model.provides) scope.set(key, read(fn));
      next = new Map();
      for (const call of model.children) {
        const key = read(call.key);
        if (next.has(key)) throw new Error(`Duplicate logical child key ${key}`);
        const values = new Map();
        for (const [id, fn] of call.inputs) values.set(id, read(fn));
        const previous = children.get(key);
        const child =
          previous?.model === call.model
            ? previous
            : createOwner(call.model, host, {}, values, scope);
        next.set(key, child);
        child.prepare(batch, values, scope, undefined, mounted);
      }
      for (const [key, old] of children) if (next.get(key) !== old) batch.removed.push(old);
    }
    function refresh(props, context, execution = committedView, attached = parentAttached) {
      const batch = { install: [], removed: [], created: [], withdraw: [] };
      prepare(batch, props, context, execution, attached);
      for (const [id, value] of execution.tx.writes) runtime.fields.set(id, value);
      for (const install of batch.install) install();
      for (const old of batch.removed) old.retire(batch.withdraw);
      queue.push(...batch.created);
      // Listeners may inspect the whole published tree during cleanup or an abort.
      release(batch.withdraw);
    }
    function publish(execution) {
      const committed = execution.tx;
      if (closing) {
        for (const [id, value] of committed.writes) runtime.fields.set(id, value);
      } else if (committed.writes.size) refresh(runtime.props, runtime.context, execution);
      execution.tx = transaction();
      const errors = [];
      for (const effect of committed.effects) {
        if (!alive) {
          errors.push({ code: 'disposed' });
          break;
        }
        effect(errors);
      }
      return errors;
    }
    function drain() {
      if (domain.busy) return;
      domain.busy = true;
      const errors = [];
      try {
        // Report failed jobs after their siblings settle; do not defer them to another caller.
        while (queue.length) {
          try {
            queue.shift()();
          } catch (error) {
            errors.push(error);
          }
        }
      } finally {
        domain.busy = false;
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length) throw new AggregateError(errors, 'Reference queue drain failed');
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
        if (!(error instanceof ReferenceFailure)) throw error;
        return { status: 'failed', reason: error.reason, source: error.source };
      }
      const errors = publish(execution);
      const result = errors.length ? { status: 'effect-failed', errors } : { status: 'committed' };
      return fn.returnsValue ? { ...result, value } : result;
    }
    function drive(work) {
      const busy = domain.busy;
      domain.busy = true;
      let failure;
      let result;
      try {
        result = work();
      } catch (error) {
        failure = { error };
      } finally {
        domain.busy = busy;
      }
      try {
        drain();
      } catch (error) {
        if (!failure) throw error;
        throw new AggregateError([failure.error, error], 'Reference turn and drain failed');
      }
      if (failure) throw failure.error;
      return result;
    }
    function submit(fn, args, source) {
      if (!alive || closing || (source && source !== input)) return withdrawn();
      if (domain.busy) {
        const { promise, resolve, reject } = Promise.withResolvers();
        queue.push(() => {
          try {
            resolve(closing || (source && source !== input) ? withdrawn() : action(fn, args));
          } catch (error) {
            reject(error);
          }
        });
        return { status: 'queued', completion: promise };
      }
      return drive(() => action(fn, args));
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
      if (!alive || closing || (task.viewOwned && !input)) return;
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
      if (!run.active) return;
      run.active = false;
      taskRuns.get(id)?.delete(run);
      const next = taskWaiting.get(id)?.shift();
      if (next && alive) start(id, next);
    }
    function advance(id, run, value) {
      if (!alive || !run.active) return;
      let result;
      try {
        result = run.iterator.next(value);
      } catch (error) {
        finish(id, run);
        if (!(error instanceof ReferenceFailure)) throw error;
        return;
      }
      let errors;
      try {
        errors = publish(run.execution);
      } catch (error) {
        // A failed publication must not leave a dead invocation at the head of a serial group.
        finish(id, run);
        throw error;
      }
      if (!alive || !run.active) return;
      if (result.done || errors.length) {
        finish(id, run);
        return;
      }
      const external = externs[result.value.external];
      if (typeof external !== 'function') {
        finish(id, run);
        throw new Error(`Reference execution: missing external ${result.value.external}`);
      }
      let pending;
      try {
        pending = external(...result.value.args, run.controller.signal);
      } catch (error) {
        pending = Promise.reject(error);
      }
      Promise.resolve(pending).then(
        (answer) => enqueue(() => advance(id, run, answer)),
        () => enqueue(() => finish(id, run))
      );
    }
    function dispatch(source, event, { facts, preventDefault } = {}) {
      if (!alive || closing || source !== input || host.hidden) return withdrawn();
      const group = model.connections.get(event);
      if (!group) throw new Error(`Reference execution: unconnected input ${event}`);
      const args = group.snapshot ? [group.snapshot(facts)] : [];
      // All responses see one committed entry view, including during nested delivery.
      let prevent = false;
      for (const when of group.responses) if (evaluate(when, args)) prevent = true;
      if (prevent) preventDefault();
      return { status: 'delivered', actions: group.actions.map((fn) => submit(fn, args, source)) };
    }
    function release(work) {
      const errors = [];
      for (const done of work) {
        try {
          done();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, 'Reference view cleanup failed');
    }
    function endView(work) {
      if (!input) return;
      input = undefined;
      work.push(() => {
        for (const id of taskRuns.keys()) if (model.tasks.get(id).viewOwned) cancel(id);
      });
      for (const fn of model.unmounted)
        work.push(() => {
          const result = action(fn, []);
          if (result.status !== 'committed')
            throw Object.assign(new Error('Reference unmount action failed'), { result });
        });
    }
    function retire(work) {
      if (!alive || closing) return;
      closing = true;
      for (const child of children.values()) child.retire(work);
      endView(work);
      work.push(() => {
        alive = false;
        for (const id of taskRuns.keys()) cancel(id);
      });
    }
    function dispose() {
      const work = [];
      retire(work);
      drive(() => release(work));
    }
    function setAttached(attached) {
      enqueue(() => {
        if (alive && !closing && parentAttached !== attached)
          refresh(runtime.props, runtime.context, committedView, attached);
      });
    }
    // Returning a writer bound to this placement lets a host retire even equal providers.
    function bindContext(values) {
      const source = {};
      const next = new Map(Object.entries(values));
      enqueue(() => {
        if (!alive || closing) return;
        refresh(runtime.props, next);
        contextSource = source;
      });
      return (changes) => update('context', changes, source);
    }
    const propsById = new Map(model.props.map((prop) => [prop.id, prop]));
    function update(kind, values, source = contextSource) {
      if (!alive || closing) return;
      const entries = Object.entries(values);
      enqueue(() => {
        if (!alive || closing || (kind === 'context' && source !== contextSource)) return;
        const next = new Map(runtime[kind]);
        let accepted;
        for (const [id, value] of entries) {
          if (kind === 'props') {
            const prop = propsById.get(id);
            if (prop?.empty === 'fallback') {
              const input = recoverProp(prop, true, value, runtime.props.get(id));
              next.set(id, input);
              if (model.dynamic.has(id) && input.kind === 'present') {
                accepted ??= { tx: transaction() };
                accepted.tx.writes.set(model.dynamic.get(id), input.value);
              }
              continue;
            }
          }
          if (kind === 'props' && model.optional.has(id) && value !== null) {
            const input = presence(value);
            if (
              model.optional.get(id) === 'fixed-instance' &&
              runtime.props.get(id).kind !== input.kind
            )
              throw new TypeError(`Reference input presence changed for ${id}`);
            next.set(id, input);
            if (model.dynamic.has(id) && value !== undefined) {
              accepted ??= { tx: transaction() };
              accepted.tx.writes.set(model.dynamic.get(id), value);
            }
            continue;
          }
          if (kind === 'context' && value === undefined) {
            next.delete(id);
            continue;
          }
          if (value == null) throw new TypeError(`Invalid reference ${kind} value ${id}`);
          next.set(id, value);
        }
        if (kind === 'props') refresh(next, runtime.context, accepted);
        else refresh(runtime.props, next);
      });
    }
    function replaceProps(values) {
      if (!alive || closing) return;
      const snapshot = { ...values };
      enqueue(() => {
        if (!alive || closing) return;
        const next = new Map();
        let accepted;
        for (const prop of model.props) {
          const id = prop.id;
          const present = Object.hasOwn(snapshot, id);
          if (prop.empty === 'fallback') {
            const input = recoverProp(prop, present, snapshot[id], runtime.props.get(id));
            next.set(id, input);
            if (model.dynamic.has(id) && input.kind === 'present') {
              accepted ??= { tx: transaction() };
              accepted.tx.writes.set(model.dynamic.get(id), input.value);
            }
            continue;
          }
          const raw = present ? snapshot[id] : prop.default;
          if (model.optional.has(id)) {
            if (present && raw === null) throw new TypeError(`Invalid reference props value ${id}`);
            const input = present ? presence(raw) : { kind: 'omitted' };
            if (
              model.optional.get(id) === 'fixed-instance' &&
              runtime.props.get(id).kind !== input.kind
            )
              throw new TypeError(`Reference input presence changed for ${id}`);
            next.set(id, input);
            if (model.dynamic.has(id) && input.kind === 'present') {
              accepted ??= { tx: transaction() };
              accepted.tx.writes.set(model.dynamic.get(id), input.value);
            }
            continue;
          }
          if (raw == null) throw new TypeError(`Invalid reference props value ${id}`);
          next.set(id, raw);
        }
        refresh(next, runtime.context, accepted);
      });
    }
    const handle = {};
    for (const item of model.projections)
      Object.defineProperty(handle, item.name, { get: () => evaluate(item.fn) });
    for (const item of model.actions) handle[item.name] = (...args) => submit(item.fn, args);
    const child = (key) => children.get(key)?.surface;
    const surface = {
      handle,
      child,
      get dispatch() {
        return input ?? withdrawn;
      },
      get text() {
        return model.text(evaluate, child);
      },
    };
    return {
      model,
      surface,
      prepare,
      retire,
      mount() {
        try {
          drive(() => refresh(inputs, inherited));
        } catch (error) {
          try {
            dispose();
          } catch (rollback) {
            throw new AggregateError([error, rollback], 'Reference mount and rollback failed');
          }
          throw error;
        }
        return Object.assign(surface, {
          bindContext,
          updateContext: (values) => update('context', values),
          detach: () => setAttached(false),
          attach: () => setAttached(true),
          hide: () => {
            host.hidden = true;
          },
          show: () => {
            host.hidden = false;
          },
          updateProps: (values) => update('props', values),
          replaceProps,
          dispose,
        });
      },
    };
  }
}
