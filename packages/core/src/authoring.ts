import type { ContextKey as HostKey, JsonObject, PropsBaseType } from '@proto.ui/types';
import type { DefHandle, RendererHandle, RunHandle } from './handles';
import type { Prototype } from './prototype';
import type { TemplateNode } from './spec/template';
import type {
  ActionContext,
  ActionHandle,
  AsHook,
  ConsumedContext,
  ContextKey,
  Definition,
  DerivedHandle,
  EventHandle,
  Field,
  Handle,
  Props,
  ReadContext,
  ReadHandle,
  Renderer,
  StateHandle,
} from './authoring-types.ts';
import { bindings } from './authoring-bindings.ts';
import { createHandle } from './handle.ts';
import { inputValue, InputRejection } from './authoring-input.ts';
import { createTaskGroup, type TaskGroup, type TaskHost } from './authoring-task.ts';
import {
  createProjection,
  createQueue,
  deliver,
  observeDelivery,
  unchanged,
  type Changes,
  type Effect,
  type Outcome,
} from './authoring-publication.ts';
import { equalValues } from './internal/value-equality.ts';

type HandleRegistry = { readonly version?: unknown; is?(value: unknown): boolean };

// Same-realm handle identity ABI owned by `./handle`. Reading it here avoids
// loading the handle allocator. Before any Core handle exists the registry is absent,
// so no value is a registered handle.
const HANDLE_IDENTITY = Symbol.for('@proto.ui/core/handle-identity/v1');
let registry: HandleRegistry | undefined;

function isCoreHandle(value: object): boolean {
  if (!registry) {
    const found = Object.getOwnPropertyDescriptor(globalThis, HANDLE_IDENTITY)?.value as
      | HandleRegistry
      | undefined;
    if (found === undefined) return false;
    if (found.version !== 1 || typeof found.is !== 'function')
      throw new TypeError('[Core] incompatible same-realm handle identity ABI; expected v1');
    registry = found;
  }
  return registry.is!(value);
}

/**
 * Plain data is an object that Core did not allocate as a handle, whose
 * prototype is `Object.prototype` or `null`, and which has no own symbol-keyed
 * property. Everything else is an identity value. String data fields, including
 * `__brand`, never decide identity: `createContextKey` and `createAnatomyFamily`
 * results are registered handles (see `./handle`), while a record that merely
 * carries the same fields stays ordinary data.
 */
function isOpaqueIdentity(value: object): boolean {
  if (isCoreHandle(value)) return true;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return true;
  return Object.getOwnPropertySymbols(value).length > 0;
}

/**
 * Structural equality for Proto composite values (records, lists, Presence, Result)
 * and IEEE language equality for scalars; handles compare by identity.
 *
 * Parity with compiled targets (C-COMPILER-FOUNDATION-0001-EQUALITY):
 * - `+0` and `-0` compare equal; `NaN` compares unequal to every number including itself,
 *   even when the same record or array reference is passed on both sides.
 * - Plain records and lists compare own structure and values recursively.
 * - Non-plain or symbol-keyed handles compare by explicit reference identity; compiled
 *   records only have string-named fields, so every compiled record is plain data here.
 */
export function equals<Value>(left: Value, right: Value): boolean {
  return equalValues(left, right, (a, b) => !isOpaqueIdentity(a) && !isOpaqueIdentity(b));
}

export type {
  ActionContext,
  ActionHandle,
  AsHook,
  ConsumedContext,
  ContextKey,
  Definition,
  DerivedHandle,
  EventHandle,
  Option,
  Presence,
  PropHandle,
  ReadContext,
  ReadHandle,
  Renderer,
  StateHandle,
} from './authoring-types.ts';
export {
  bindTaskExtern,
  declareExtern,
  delay,
  type ExternHandle,
  type TaskContext,
  type TaskExtern,
  type TaskHandle,
  type Result,
} from './authoring-task.ts';
export { InputRejection } from './authoring-input.ts';
export { tw, type StyleHandle as StyleTokens } from './spec/feedback/style.ts';
export type { TemplateNode } from './spec/template';
export type { SvgFactories, SvgTemplateNode as SvgNode } from './spec/template';
export type { Prototype } from './prototype';

export const text = Object.freeze({
  fold: (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(),
  contains: (value: string, query: string) => value.includes(query),
});

export function createContextKey<T>(debugName: string): ContextKey<T> {
  return createHandle({ __brand: 'ContextKey' as const, debugName }) as ContextKey<T>;
}

interface Installation {
  def: Definition;
  hooks: Map<object, unknown>;
  active: Set<object>;
}
let installation: Installation | undefined;
export function defineAsHook<T>(declaration: {
  name: string;
  setup(def: Definition): T;
}): AsHook<T> {
  function install(): T {
    const owner = installation;
    if (!owner) throw new Error(`[Authoring] ${declaration.name} requires setup`);
    if (owner.hooks.has(install)) return owner.hooks.get(install) as T;
    if (owner.active.has(install))
      throw new Error(`[Authoring] recursive hook ${declaration.name}`);
    owner.active.add(install);
    try {
      const result = declaration.setup(owner.def);
      owner.hooks.set(install, result);
      return result;
    } finally {
      owner.active.delete(install);
    }
  }
  return install;
}

export interface AuthoringHost {
  target: TaskHost['target'];
  bind?: TaskHost['bind'];
  onInputRejection?(reason: InputRejection): void;
  onTaskError?(error: unknown): void;
}
interface Declaration {
  name: string;
  setup(def: Definition): (renderer: Renderer) => TemplateNode;
}
type Bridge = (spec: Prototype) => Prototype;
const declarations = new WeakMap<Prototype, Declaration>();

/** Bind host capabilities outside the shared authored module, including its children. */
export function bindAuthoring(proto: Prototype, host: AuthoringHost): Prototype {
  const bound = new WeakMap<Prototype, Prototype>();
  function bind(source: Prototype): Prototype {
    const saved = bound.get(source);
    if (saved) return saved;
    const decl = declarations.get(source);
    if (!decl) throw new TypeError('[Authoring] expected an authored prototype');
    const result: Prototype = {
      name: decl.name,
      setup: (def) => installOwner(def, decl, bind, host),
    };
    bound.set(source, result);
    return result;
  }
  return bind(proto);
}

export function definePrototype(decl: Declaration): Prototype {
  if (!decl.name.trim() || typeof decl.setup !== 'function')
    throw new TypeError('[Authoring] expected a named prototype with setup');
  const proto: Prototype = {
    name: decl.name,
    setup: (def) => installOwner(def, decl, (child) => child),
  };
  declarations.set(proto, decl);
  return proto;
}

type AnyRead = ReadHandle<unknown>;
type TaskLifetime = Pick<TaskGroup<[], void>, 'bindView' | 'dispose'>;
type Signal = ActionHandle<[], void>;
type Projection = ReturnType<typeof createProjection>;
type Provider = { key: HostKey; compute: (read: ReadContext) => unknown; current?: unknown };

/** Only ordinary Proto values cross an instance boundary. Never freeze caller-owned data. */
function snapshot(value: unknown): unknown {
  if (value == null || typeof value === 'function')
    throw new TypeError('[Authoring] expected data');
  if (typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value))
    throw new TypeError('[Authoring] invalid Unicode');
  if (typeof value !== 'object' || isCoreHandle(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(snapshot));
  if (isOpaqueIdentity(value)) throw new TypeError('[Authoring] expected a plain record');
  return Object.freeze(
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, snapshot(item)]))
  );
}

function installOwner(
  def: DefHandle<PropsBaseType>,
  decl: Declaration,
  bind: Bridge,
  host?: AuthoringHost
) {
  const inputs = new Map<string, { spec: Field; key: object }>();
  const cells: Changes = new Map();
  const initializers = new Map<object, (read: ReadContext) => unknown>();
  const derivations = new Map<object, (read: ReadContext) => unknown>();
  const actions = bindings('action', new WeakMap<Handle<'action'>, object>());
  const events = new Map<object, string>();
  const projections: Projection[] = [];
  const providers: Provider[] = [];
  const consumed = new Map<object, HostKey>();
  const controlled = new Map<object, { request: object; local?: object }>();
  const observers: { keys: readonly AnyRead[]; signal: Signal; last?: readonly unknown[] }[] = [];
  const created: Signal[] = [];
  const cleanup: Signal[] = [];
  const tasks = new Map<Handle<'task'>, TaskLifetime>();
  const groups = bindings('task', tasks);
  const { dispatch, enqueue } = createQueue();
  let runtime: RunHandle<PropsBaseType>;
  let alive = false;
  let epoch: AbortController | undefined;
  let declaring = true;
  function make<T>(): T {
    if (!declaring) throw new Error('[Authoring] declarations require setup');
    return createHandle({}) as T;
  }
  function readView(writes?: Changes, valid: () => boolean = () => alive): ReadContext {
    const resolving = new Set<object>();
    const get = (key: object): unknown => {
      if (!valid()) throw new Error('[Authoring] expired read context');
      if (writes?.has(key)) return writes.get(key);
      if (cells.has(key)) return cells.get(key);
      const compute = derivations.get(key);
      if (!compute) throw new TypeError('[Authoring] foreign or uninitialized handle');
      if (resolving.has(key)) throw new Error('[Authoring] cyclic read');
      resolving.add(key);
      try {
        return compute(view);
      } finally {
        resolving.delete(key);
      }
    };
    const view: ReadContext = { get: get as ReadContext['get'] };
    return view;
  }
  function submit<A extends readonly unknown[], R>(action: ActionHandle<A, R>, ...args: A) {
    return dispatch(() => {
      if (!alive) return { status: 'disposed' };
      const tx = segment();
      try {
        const result = actions.get(action)(tx.run, ...args);
        return tx.publish(result);
      } finally {
        tx.discard();
      }
    });
  }
  function publish(writes: Changes, effects: Effect[], value?: unknown, initial = false): Outcome {
    if (!alive) return { status: 'disposed' };
    let changed = initial;
    for (const [key, next] of writes) {
      if (!unchanged(cells.get(key), next)) {
        changed = true;
        break;
      }
    }
    if (!changed) return deliver(effects, value);
    // Evaluate every outward computation against the same tentative view. If any
    // read fails, no public field, observer baseline or provider has advanced.
    let preparing = true;
    const read = readView(writes, () => preparing);
    let projected: unknown[], provided: unknown[], watched: unknown[][];
    try {
      projected = projections.map((p) => snapshot(read.get(p.handle)));
      provided = providers.map((p) => snapshot(p.compute(read)));
      watched = observers.map((o) => o.keys.map((key) => snapshot(read.get(key))));
    } finally {
      preparing = false;
    }
    for (const [key, next] of writes) cells.set(key, next);
    for (const [index, observer] of observers.entries()) {
      const next = watched[index]!;
      if (!initial && !unchanged(observer.last, next)) observeDelivery(submit(observer.signal));
      observer.last = next;
    }
    const notifications: Effect[] = [];
    for (const [index, provider] of providers.entries()) {
      const next = provided[index];
      if (!unchanged(provider.current, next)) {
        provider.current = next;
        notifications.push(() =>
          runtime.context.update(provider.key, { value: next } as JsonObject)
        );
      }
    }
    for (const [index, projection] of projections.entries())
      projection.publish(projected[index], initial, notifications);
    if (!initial) notifications.push(() => runtime.update());
    notifications.push(...effects);
    return deliver(notifications, value);
  }

  function segment() {
    const writes: Changes = new Map();
    const effects: Effect[] = [];
    let open = true;
    function check() {
      if (!open || !alive) throw new Error('[Authoring] expired action segment');
    }
    const stage = (effect: Effect) => {
      check();
      effects.push(effect);
    };
    const read = readView(writes, () => open && alive);
    const run: ActionContext = {
      get: read.get,
      now() {
        check();
        return performance.now();
      },
      set(state, next) {
        check();
        if (!initializers.has(state)) throw new TypeError('[Authoring] expected an owned state');
        writes.set(state, snapshot(next));
      },
      emit(event, data) {
        check();
        const name = events.get(event);
        if (name === undefined) throw new TypeError('[Authoring] foreign event');
        const payload = snapshot(data);
        stage(() => runtime.expose.emit(name, payload));
      },
      start(task, ...args) {
        groups.get(task).start(stage, snapshot(args) as typeof args);
      },
      cancel(task) {
        groups.get(task).cancel(stage);
      },
    };
    return {
      run,
      publish(result?: unknown) {
        check();
        open = false;
        return publish(writes, effects, result);
      },
      discard() {
        open = false;
      },
    };
  }
  function taskHost(): TaskHost {
    if (!host) throw new Error('[Authoring] tasks require a bound host');
    return {
      target: host.target,
      enqueue,
      now: () => performance.now(),
      bind: host.bind ?? (() => undefined),
      report:
        host.onTaskError ??
        ((error) => {
          throw error;
        }),
      open() {
        const tx = segment();
        return {
          get: tx.run.get,
          set: tx.run.set,
          commit() {
            observeDelivery(tx.publish());
          },
          discard: tx.discard,
        };
      },
    };
  }
  function inputChanges(raw: Readonly<Record<string, unknown>>): Changes {
    const writes: Changes = new Map();
    for (const [name, input] of inputs) {
      const previous = cells.get(input.key);
      const next = inputValue(name, input.spec, raw, previous);
      writes.set(input.key, next);
      const pair = controlled.get(input.key);
      if (
        pair?.local &&
        previous &&
        (previous as { kind: string }).kind === 'present' &&
        (next as { kind: string }).kind === 'omitted'
      ) {
        writes.set(pair.local, (previous as { value: unknown }).value);
      }
    }
    return writes;
  }
  function consume(key: HostKey, run: RunHandle<PropsBaseType>) {
    const next = run.context.tryReadAncestor(key);
    if (!next || !Object.hasOwn(next, 'value'))
      throw new Error(`[Authoring] required Context unavailable: ${key.debugName}`);
    return snapshot(next.value);
  }
  function listen(action: Signal) {
    actions.get(action);
    return () => observeDelivery(submit(action));
  }
  const definition: Definition = {
    props: {
      define<const S extends Record<string, Field>>(schema: S): Props<S> {
        const fields: Record<string, object> = Object.create(null);
        for (const [name, spec] of Object.entries(schema)) {
          if (inputs.has(name)) throw new TypeError(`[Authoring] duplicate input ${name}`);
          const key = make<object>();
          fields[name] = key;
          inputs.set(name, { spec, key });
          const defaults = 'default' in spec ? { default: spec.default } : {};
          if (spec.type === 'enum') {
            def.props.define({ [name]: { type: 'enum', options: spec.options, ...defaults } });
          } else {
            const type = spec.type === 'string-list' ? 'any' : spec.type;
            def.props.define({ [name]: { type, ...defaults } });
          }
        }
        return Object.freeze(fields) as Props<S>;
      },
    },
    state: {
      define<T>(_name: string, options: { initialize(read: ReadContext): T }) {
        const key = make<StateHandle<T>>();
        initializers.set(key, options.initialize);
        return key;
      },
    },
    derive<T>(_name: string, compute: (read: ReadContext) => T) {
      const key = make<DerivedHandle<T>>();
      derivations.set(key, compute);
      return key;
    },
    context: {
      provide(key, compute) {
        def.context.provide(key, {});
        providers.push({ key, compute });
      },
      consume<T>(key: ContextKey<T>) {
        const field = make<ConsumedContext<T>>();
        consumed.set(field, key);
        def.context.trySubscribeAncestor(key, (run) => {
          if (!alive) return;
          const next = consume(key, run);
          observeDelivery(dispatch(() => publish(new Map([[field, next]]), [])));
        });
        return field;
      },
    },
    action<A extends readonly unknown[], R>(
      _name: string,
      execute: (run: ActionContext, ...args: A) => R
    ) {
      const key = make<ActionHandle<A, R>>();
      actions.set(key, execute);
      return key;
    },
    task(name, options, execute) {
      if (!declaring) throw new Error('[Authoring] tasks require setup');
      const task = createTaskGroup(taskHost(), name, options, execute, options.lifetime);
      groups.set(task.handle, task);
      return task.handle;
    },
    expose: {
      action<A extends readonly unknown[], R>(name: string, action: ActionHandle<A, R>) {
        actions.get(action);
        def.expose.method(name, (...args: A) =>
          alive ? submit(action, ...(snapshot(args) as A)) : { status: 'disposed' }
        );
      },
      event<T>(name: string) {
        const event = make<EventHandle<T>>();
        events.set(event, name);
        def.expose.event(name, { payload: 'json', options: { delivery: 'propagate' } });
        return event;
      },
      state(name, handle) {
        const projection = createProjection(handle);
        projections.push(projection);
        def.expose.value(name, projection.value);
      },
      controlled(prop, request, local) {
        if (
          !events.has(request) ||
          (local && !initializers.has(local)) ||
          !Array.from(inputs.values()).some(({ key }) => key === prop)
        )
          throw new TypeError('[Authoring] controlled inputs require local declarations');
        controlled.set(prop, { request, local });
      },
    },
    observe(watched, signal) {
      actions.get(signal);
      observers.push({
        keys: Array.isArray(watched) ? [...watched] : [watched as AnyRead],
        signal,
      });
    },
    event: {
      on(type, action) {
        def.event.on(type, listen(action));
      },
      onGlobal(type, action) {
        def.event.onGlobal(type, listen(action));
      },
    },
    lifecycle: {
      onCreated(action) {
        actions.get(action);
        created.push(action);
      },
      onUnmounted(action) {
        actions.get(action);
        cleanup.push(action);
      },
    },
  };
  const parent = installation;
  installation = { def: definition, hooks: new Map(), active: new Set() };
  let render: ReturnType<Declaration['setup']>;
  try {
    render = decl.setup(definition);
  } finally {
    declaring = false;
    installation = parent;
  }
  if (inputs.size)
    def.props.watchRawAll((_run, raw) => {
      if (!alive) return;
      let next: Changes;
      try {
        next = inputChanges(raw);
      } catch (error) {
        if (!(error instanceof InputRejection) || !host?.onInputRejection) throw error;
        host.onInputRejection(error);
        return;
      }
      observeDelivery(dispatch(() => publish(next, [])));
    });
  def.lifecycle.onCreated((run) => {
    runtime = run;
    const writes = inputChanges(run.props.getRaw());
    for (const [field, key] of consumed) writes.set(field, consume(key, run));
    let initializing = true;
    const read = readView(writes, () => initializing);
    try {
      for (const [key, initialize] of initializers) writes.set(key, snapshot(initialize(read)));
    } finally {
      initializing = false;
    }
    alive = true;
    observeDelivery(dispatch(() => publish(writes, [], undefined, true)));
    for (const signal of created) observeDelivery(submit(signal));
  });
  if (tasks.size)
    def.lifecycle.onMounted(() => {
      epoch = new AbortController();
      for (const task of tasks.values()) task.bindView(epoch.signal);
    });
  def.lifecycle.onUnmounted(() => {
    epoch?.abort();
    epoch = undefined;
    if (alive) for (const signal of cleanup) observeDelivery(submit(signal));
  });
  def.lifecycle.onBeforeDispose(() => {
    alive = false;
    const effects: Effect[] = [];
    for (const task of tasks.values()) effects.push(() => task.dispose());
    for (const projection of projections) projection.disconnect(effects);
    observeDelivery(deliver(effects));
  });
  return <P extends PropsBaseType>(renderer: RendererHandle<P>) => {
    let rendering = true;
    try {
      return render({
        get: readView(undefined, () => rendering && alive).get,
        svg: renderer.svg,
        slot: renderer.slot,
        el(tag, options, children) {
          const style = options?.style;
          // Legacy Template owns mutable tokens. Keep the author's read view immutable.
          return style
            ? renderer.el(tag, { style: { kind: style.kind, tokens: [...style.tokens] } }, children)
            : renderer.el(tag, children ?? null);
        },
        child(proto, { key, props }) {
          const child = bind(proto);
          const type = {
            kind: 'prototype' as const,
            name: child.name,
            ref: child,
            invocation: { key, props: snapshot(props) },
          };
          return renderer.el(type);
        },
      });
    } finally {
      rendering = false;
    }
  };
}
