import type {
  AsHookDisposer,
  AsHookInstanceState,
  AsHookChildResult,
  AsHookMode,
  AsHookRuntime,
  AsHookResult,
  AsHookTraceEntry,
  BorrowedStateHandle,
  DefHandle,
  OwnedStateHandle,
  RenderFn,
  RunHandle,
} from '@proto.ui/core';
import { bindAsHookRuntime } from '@proto.ui/core/internal';
import type { PropsBaseType } from '@proto.ui/types';
import type { StatePort } from '@proto.ui/module-state';
import { illegalPhase } from './guard';

const TRACES = new WeakMap<object, TraceStore>();

type TraceStore = {
  entries: AsHookTraceEntry[];
  nameSet: Set<string>;
};

type DefRuntimeState = {
  getPhase(): 'setup' | 'render' | 'callback' | 'unknown';
  prototypeName: string;
};

type AsHookMeta = { privileged: boolean; mode?: AsHookMode };
type EffectKind = 'props' | 'state' | 'context' | 'event' | 'feedback';
type StateNameEntry = { stateId?: unknown };
type EffectFrame = {
  name: string;
  order: number;
  privileged: boolean;
  mode?: AsHookMode;
  effects: Record<EffectKind, unknown[]>;
  asHooks: AsHookChildResult[];
  stateNames: Map<string, StateNameEntry>;
};

type StateHandleLike = {
  get: () => unknown;
  setDefault?: (v: unknown) => void;
  set?: (v: unknown, reason?: unknown) => void;
  __stateId?: unknown;
  __stateName?: unknown;
  __stateSemantic?: unknown;
  __stateKind?: unknown;
  __stateSpec?: unknown;
};

type CapturedEntryLike = {
  op?: unknown;
  handle?: unknown;
  off?: () => void;
  key?: unknown;
  fn?: unknown;
};

type BorrowedStateHandleWithMeta<V, P extends PropsBaseType> = BorrowedStateHandle<V, P> & {
  __stateId?: unknown;
  __stateName?: unknown;
  __stateSemantic?: unknown;
  __stateKind?: unknown;
  __stateSpec?: unknown;
};

type MutableAsHookDisposers = {
  all: readonly AsHookDisposer[];
  props?: readonly AsHookDisposer[];
  context?: readonly AsHookDisposer[];
  event?: readonly AsHookDisposer[];
  feedback?: readonly AsHookDisposer[];
  rule?: readonly AsHookDisposer[];
};

function isStateHandleLike(x: unknown): x is StateHandleLike {
  return (
    !!x &&
    typeof x === 'object' &&
    typeof (x as StateHandleLike).get === 'function' &&
    !!(x as StateHandleLike).__stateId
  );
}

function collectNamedStateHandles(entries: unknown[]): Record<string, StateHandleLike> | undefined {
  const named = new Map<string, StateHandleLike>();
  const seenIds = new Set<unknown>();

  for (const entry of entries) {
    const handle =
      (entry as CapturedEntryLike | null | undefined)?.op === 'expose.state' ||
      (entry as CapturedEntryLike | null | undefined)?.op === 'a11y.state'
        ? (entry as CapturedEntryLike).handle
        : entry;
    if (!isStateHandleLike(handle)) continue;

    const name = handle.__stateName;
    if (typeof name !== 'string' || !name) continue;

    const id = handle.__stateId ?? name;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    named.set(name, handle);
  }

  if (named.size === 0) return undefined;
  return Object.fromEntries(named);
}

function collectDisposers(
  entries: unknown[],
  predicate?: (entry: unknown) => boolean
): Array<() => void> {
  const out: Array<() => void> = [];
  for (const entry of entries) {
    if (predicate && !predicate(entry)) continue;
    if (typeof entry === 'function') {
      out.push(entry as () => void);
      continue;
    }
    const off = (entry as CapturedEntryLike | null | undefined)?.off;
    if (typeof off === 'function') out.push(off);
  }
  return out;
}

function wrapSetupOnlyDisposer(
  disposer: () => void,
  ensureSetup: (op: string) => void
): () => void {
  return () => {
    ensureSetup('asHook.disposer');
    disposer();
  };
}

function collectKeyedEntries(
  entries: unknown[],
  op: 'expose.event' | 'expose.method'
): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const entry of entries) {
    const rec = entry as CapturedEntryLike | null | undefined;
    if (rec?.op !== op || typeof rec.key !== 'string' || !rec.key) continue;
    out[rec.key] = op === 'expose.event' ? rec.key : rec.fn;
  }
  return Object.keys(out).length ? (op === 'expose.method' ? Object.freeze(out) : out) : undefined;
}

function getOrCreateTrace(proto: object): TraceStore {
  let store = TRACES.get(proto);
  if (!store) {
    store = { entries: [], nameSet: new Set() };
    TRACES.set(proto, store);
    if (Object.isExtensible(proto) && !Object.hasOwn(proto, '__asHooks')) {
      Object.defineProperty(proto, '__asHooks', {
        get: () => Object.freeze(store!.entries.slice()),
        enumerable: false,
        configurable: false,
      });
    }
  }
  return store;
}

function createBorrowedHandle<P extends PropsBaseType, V>(
  port: StatePort,
  handle: StateHandleLike
): BorrowedStateHandle<V, P> {
  const raw = port.createBorrowedHandle(handle as unknown as OwnedStateHandle<V>);

  const borrowed: BorrowedStateHandleWithMeta<V, P> = {
    get: () => raw.get() as V,
    setDefault: (v: V) => raw.setDefault(v),
    set: (v: V, reason?: unknown) => raw.set(v, reason),
    watch: (cb) => raw.watch((ctx, e) => cb(ctx as RunHandle<P>, e)),
  };

  borrowed.__stateId = handle.__stateId;
  borrowed.__stateName = handle.__stateName;
  borrowed.__stateSemantic = handle.__stateSemantic;
  borrowed.__stateKind = handle.__stateKind;
  borrowed.__stateSpec = handle.__stateSpec;

  return borrowed;
}

function projectStateValue<P extends PropsBaseType>(
  port: StatePort,
  value: unknown,
  seen = new Map<object, unknown>()
): unknown {
  if (isStateHandleLike(value)) {
    return typeof value.set === 'function' && typeof value.setDefault === 'function'
      ? createBorrowedHandle<P, unknown>(port, value)
      : value;
  }
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  const isArr = Array.isArray(value);
  if (!isArr) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
  }
  const out: any = isArr ? [] : {};
  seen.set(value, out);
  let changed = false;
  if (isArr) {
    for (let i = 0; i < value.length; i += 1) {
      const next = projectStateValue<P>(port, value[i], seen);
      if (next !== value[i]) changed = true;
      out.push(next);
    }
  } else {
    for (const [k, v] of Object.entries(value)) {
      const next = projectStateValue<P>(port, v, seen);
      if (next !== v) changed = true;
      out[k] = next;
    }
  }
  if (!changed) seen.set(value, value);
  return changed ? out : value;
}

export function createAsHookStateProjector<P extends PropsBaseType>(
  port?: StatePort
): <T>(state: T) => T {
  if (!port) return (state) => state;
  return <T>(state: T) => projectStateValue<P>(port, state) as T;
}

export function attachAsHookRuntime<P extends PropsBaseType, E = Record<string, unknown>>(
  def: DefHandle<P, E>,
  st: DefRuntimeState,
  proto: object,
  opt?: { projectState?: <T>(state: T) => T }
): AsHookRuntime {
  const trace = getOrCreateTrace(proto);
  const instances = new Map<
    string,
    { order: number; state: AsHookInstanceState; mode: AsHookMode }
  >();
  const registrationKinds = new Map<string, boolean>();
  const frameStack: EffectFrame[] = [];
  const rootStateNames = new Map<string, StateNameEntry>();
  let instanceOrder = 0;
  const projectState: <T>(state: T) => T = opt?.projectState ?? (<T>(state: T) => state);

  const createFrame = (
    name: string,
    meta: { order: number; privileged: boolean; mode?: AsHookMode }
  ): EffectFrame => ({
    name,
    order: meta.order,
    privileged: meta.privileged,
    mode: meta.mode,
    asHooks: [],
    stateNames: new Map(),
    effects: {
      props: [],
      state: [],
      context: [],
      event: [],
      feedback: [],
    },
  });

  const compact = (values: unknown[]): unknown => {
    if (values.length === 0) return undefined;
    if (values.length === 1) return values[0];
    return values.slice();
  };

  const ensureSetup = (op: string) => {
    const phase = st.getPhase();
    if (phase !== 'setup') {
      illegalPhase(op, st.prototypeName, phase, `Use 'asHook' in setup only.`);
    }
  };

  const validateStateName = (name: string): void => {
    if (typeof name !== 'string' || name.length === 0) {
      throw new Error(`[State] state name must be a non-empty string.`);
    }
  };

  const registerStateNameIn = (
    names: Map<string, StateNameEntry>,
    name: string,
    stateId?: unknown
  ): void => {
    validateStateName(name);
    const existing = names.get(name);
    if (!existing) {
      names.set(name, { stateId });
      return;
    }
    if (
      typeof existing.stateId !== 'undefined' &&
      typeof stateId !== 'undefined' &&
      Object.is(existing.stateId, stateId)
    ) {
      return;
    }
    throw new Error(`[State] duplicate state name in setup frame: ${name}`);
  };

  const runtime: AsHookRuntime = {
    ensureSetup,
    register: (name: string, meta: AsHookMeta) => {
      const privileged = !!meta.privileged;
      if (registrationKinds.has(name) && registrationKinds.get(name) !== privileged) {
        throw new Error(
          `[AsHook] ${name}: privileged and authored hooks cannot share a registration name.`
        );
      }
      registrationKinds.set(name, privileged);
      const mode = meta.mode ?? 'once';
      const existing = instances.get(name);

      if (mode === 'multiple' || !existing) {
        const order = instanceOrder++;
        const state: AsHookInstanceState = { store: {} };
        if (mode !== 'multiple') instances.set(name, { order, state, mode });
        if (!trace.nameSet.has(name)) {
          trace.nameSet.add(name);
          trace.entries.push({ name, order, privileged, mode });
        }
        return { action: 'setup' as const, order, state };
      }

      if (existing.mode === 'once' || mode === 'once') {
        return { action: 'skip' as const, order: existing.order, state: existing.state };
      }

      return { action: 'configure' as const, order: existing.order, state: existing.state };
    },
    beginCapture: (
      name: string,
      meta: { order: number; privileged: boolean; mode?: AsHookMode }
    ) => {
      frameStack.push(createFrame(name, meta));
    },
    recordCaptured: (kind: EffectKind, entry: unknown) => {
      if (frameStack.length === 0) return;
      const frame = frameStack[frameStack.length - 1];
      frame.effects[kind].push(entry);
    },
    recordAsHookResult: (entry: AsHookChildResult) => {
      ensureSetup('asHook.result');
      const frame = frameStack[frameStack.length - 1];
      if (!frame) return;
      frame.asHooks.push(Object.freeze({ ...entry }));
    },
    registerStateName: (name: string, stateId?: unknown) => {
      ensureSetup('def.state');
      const frame = frameStack[frameStack.length - 1];
      registerStateNameIn(frame ? frame.stateNames : rootStateNames, name, stateId);
    },
    endCapture: (render?: RenderFn) => {
      const frame = frameStack.pop();
      if (!frame) return render ? { render } : {};

      const result: AsHookResult<P, { state: Record<string, OwnedStateHandle<unknown>> }> = {};
      for (const kind of ['props', 'state', 'context', 'event', 'feedback'] as const) {
        const compacted = compact(frame.effects[kind]);
        if (compacted !== undefined) (result as Record<string, unknown>)[kind] = compacted;
      }
      const stateHandles = collectNamedStateHandles(frame.effects.state);
      const methods = collectKeyedEntries(frame.effects.context, 'expose.method');
      const eventKeys = collectKeyedEntries(frame.effects.event, 'expose.event') as
        | Record<string, string>
        | undefined;
      const wrapGroup = (entries: unknown[], pred?: (entry: unknown) => boolean) =>
        collectDisposers(entries, pred).map((d) => wrapSetupOnlyDisposer(d, ensureSetup));
      const groupedDisposers: Array<[keyof Omit<MutableAsHookDisposers, 'all'>, AsHookDisposer[]]> =
        [
          ['props', wrapGroup(frame.effects.props)],
          [
            'context',
            wrapGroup(frame.effects.context, (entry) => {
              const op = (entry as CapturedEntryLike | null | undefined)?.op;
              return op === 'subscribe' || op === 'trySubscribe' || op === 'trySubscribeAncestor';
            }),
          ],
          [
            'rule',
            wrapGroup(
              frame.effects.context,
              (entry) => (entry as CapturedEntryLike | null | undefined)?.op === 'rule'
            ),
          ],
          ['event', wrapGroup(frame.effects.event)],
          ['feedback', wrapGroup(frame.effects.feedback)],
        ];
      const allDisposers = groupedDisposers.flatMap(([, list]) => list);

      let projectedStateHandles: Record<string, BorrowedStateHandle<unknown, P>> | undefined;
      if (typeof stateHandles !== 'undefined') {
        projectedStateHandles = projectState(stateHandles) as unknown as Record<
          string,
          BorrowedStateHandle<unknown, P>
        >;
        result.stateHandles = Object.freeze(projectedStateHandles);
        result.getState = (key: string) =>
          (projectedStateHandles as Record<string, BorrowedStateHandle<unknown, P>>)[key];
      }
      if (methods) {
        result.methods = methods;
        result.getMethod = (key: string) => methods[key];
      }
      if (frame.asHooks.length > 0) {
        const asHooks = Object.freeze(frame.asHooks.slice());
        result.asHooks = asHooks;
        result.getAsHook = (name: string) => asHooks.find((entry) => entry.name === name);
        result.getAsHookHandle = <Handle = unknown>(name: string) =>
          asHooks.find((entry) => entry.name === name)?.handle as Handle | undefined;
      }
      if (projectedStateHandles || eventKeys || methods || frame.asHooks.length > 0) {
        const artifacts: Record<string, unknown> = {};
        if (projectedStateHandles) artifacts.stateHandles = result.stateHandles;
        if (eventKeys) artifacts.eventKeys = Object.freeze(eventKeys);
        if (methods) artifacts.methods = methods;
        if (frame.asHooks.length > 0) artifacts.asHooks = result.asHooks;
        result.artifacts = Object.freeze(artifacts);
      }
      if (allDisposers.length > 0) {
        const disposers: MutableAsHookDisposers = { all: Object.freeze(allDisposers) };
        for (const [key, list] of groupedDisposers) {
          if (list.length > 0) disposers[key] = Object.freeze(list);
        }
        result.disposers = Object.freeze(disposers);
      }
      if (typeof render === 'function') result.render = render;

      return result;
    },
    abortCapture: () => {
      if (frameStack.length === 0) return;
      frameStack.pop();
    },
    projectState: <T>(state: T): T => {
      return projectState(state);
    },
    getTrace: () => trace.entries.slice(),
  };

  bindAsHookRuntime(def as object, runtime);
  return runtime;
}
