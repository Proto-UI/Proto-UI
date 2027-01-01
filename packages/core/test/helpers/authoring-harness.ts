import { createOverlaySurface } from '../../../modules/overlay/src/authoring-surface';
import type { AnatomyPartView, DefHandle, Prototype, RunHandle } from '@proto.ui/core';
import { createRendererPrimitives } from '../../src/spec/template';
import { enterActiveAsHookContext, exitActiveAsHookContext } from '../../src/internal';
import { installCorePresenceLayer } from '@proto.ui/core/authoring-presence';

installCorePresenceLayer();

type LifecycleBag = {
  created: Array<(run: RunHandle<any>) => void>;
  mounted: Array<(run: RunHandle<any>) => void>;
  unmounted: Array<(run: RunHandle<any>) => void>;
  beforeDispose: Array<(run: RunHandle<any>) => void>;
};

/** The overlay module runs the layer; here only its handle is replaced. */
export const overlayFacade = (overlay: object) => ({
  createLayer: (host: object) =>
    createOverlaySurface({
      ...host,
      overlay,
      port: {
        setViewActive: () => undefined,
        markPresenceBound: () => undefined,
        reconcileViewResourcesAfterCallback: () => undefined,
      },
    } as never),
});

export function createTestHarness(options?: {
  rawProps?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  facades?: Record<string, unknown>;
  anatomyParts?: Record<string, readonly AnatomyPartView[]>;
  anatomySelfIndex?: number;
  descendants?: RunHandle<any>['anatomy']['descendantsOf'];
  emit?: (name: string, payload?: unknown) => void;
  feedbackPresence?: Record<string, unknown>;
  feedbackPresenceRuntime?: Record<string, unknown>;
  stylePresence?: (presentation: unknown) => () => void;
}) {
  const lifecycle: LifecycleBag = {
    created: [],
    mounted: [],
    unmounted: [],
    beforeDispose: [],
  };
  const exposes = new Map<string, unknown>();
  const events = new Map<string, Array<(run: RunHandle<any>, ev: unknown) => void>>();
  const globalEvents = new Map<string, Array<(run: RunHandle<any>, ev: unknown) => void>>();
  const claims: Array<{ family: unknown; decl: unknown }> = [];
  const partSubscribers = new Map<
    string,
    Array<(run: RunHandle<any>, parts: readonly AnatomyPartView[]) => void>
  >();
  const rules: Array<{ spec: unknown }> = [];
  const materialSlots: unknown[] = [];
  const presentChanges: boolean[] = [];
  let updates = 0;

  const states = new Map<string, { value: unknown; set: (v: unknown) => void }>();

  const def = {
    lifecycle: {
      onCreated: (cb: (run: RunHandle<any>) => void) => lifecycle.created.push(cb),
      onMounted: (cb: (run: RunHandle<any>) => void) => lifecycle.mounted.push(cb),
      onUpdated: () => undefined,
      onUnmounted: (cb: (run: RunHandle<any>) => void) => lifecycle.unmounted.push(cb),
      onBeforeDispose: (cb: (run: RunHandle<any>) => void) => lifecycle.beforeDispose.push(cb),
    },
    props: {
      define: () => undefined,
      setDefaults: () => undefined,
      watch: () => () => undefined,
      watchAll: () => () => undefined,
      watchRaw: () => () => undefined,
      watchRawAll: () => () => undefined,
    },
    state: {
      bool: (name: string, initial: boolean) => {
        const entry: { value: unknown; set: (next: unknown) => void } = {
          value: initial,
          set(next: unknown) {
            entry.value = next;
          },
        };
        states.set(name, entry);
        return {
          get: () => entry.value,
          set: (v: boolean) => entry.set(v),
          setDefault: () => undefined,
          watch: () => () => undefined,
        };
      },
      string: (name: string, initial: string) => {
        const entry: { value: unknown; set: (next: unknown) => void } = {
          value: initial,
          set(next: unknown) {
            entry.value = next;
          },
        };
        states.set(name, entry);
        return {
          get: () => entry.value,
          set: (v: string) => entry.set(v),
          setDefault: () => undefined,
          watch: () => () => undefined,
        };
      },
    },
    feedback: {
      material: {
        declare: (slot: unknown) => {
          materialSlots.push(slot);
          return () => undefined;
        },
        use: () => () => undefined,
      },
      style: {
        use: () => () => undefined,
        ...(options?.stylePresence ? { presence: options.stylePresence } : {}),
      },
      presence: options?.feedbackPresence ?? {},
    },
    rule: (spec: unknown) => {
      rules.push({ spec });
      return { id: rules.length, dispose: () => undefined };
    },
    expose: Object.assign(() => undefined, {
      event: (key: string) => exposes.set(`event:${key}`, true),
      state: (key: string, handle: unknown) => exposes.set(key, handle),
      value: (key: string, val: unknown) => exposes.set(key, val),
      method: (key: string, fn: unknown) => exposes.set(key, fn),
    }),
    event: {
      on: (type: string, cb: (run: RunHandle<any>, ev: unknown) => void) => {
        const list = events.get(type) ?? [];
        list.push(cb);
        events.set(type, list);
        return {} as never;
      },
      off: () => undefined,
      onGlobal: (type: string, cb: (run: RunHandle<any>, ev: unknown) => void) => {
        const list = globalEvents.get(type) ?? [];
        list.push(cb);
        globalEvents.set(type, list);
        return {} as never;
      },
    },
    context: {
      provide: () => undefined,
      subscribe: () => () => undefined,
      trySubscribe: () => () => undefined,
      trySubscribeAncestor: () => () => undefined,
    },
    anatomy: {
      claim: (family: unknown, decl: unknown) => claims.push({ family, decl }),
      subscribeParts: (
        _family: unknown,
        role: string,
        cb: (run: RunHandle<any>, parts: readonly AnatomyPartView[]) => void
      ) => {
        const list = partSubscribers.get(role) ?? [];
        list.push(cb);
        partSubscribers.set(role, list);
        return () => {
          const idx = list.indexOf(cb);
          if (idx >= 0) list.splice(idx, 1);
        };
      },
    },
  } as unknown as DefHandle<any>;

  const run = {
    update: () => {
      updates += 1;
    },
    lifecycle: {
      setPresent: (present: boolean) => presentChanges.push(present),
      captureViewOperation: () => null,
    },
    meta: {
      get: (key: string) => options?.meta?.[key],
    },
    props: {
      get: () => options?.rawProps ?? {},
      getRaw: () => options?.rawProps ?? {},
      isProvided: (key: string) => Object.hasOwn(options?.rawProps ?? {}, key),
    },
    context: {
      read: () => ({}),
      tryRead: () => null,
      tryReadAncestor: () => null,
      update: () => undefined,
      tryUpdate: () => false,
    },
    expose: {
      emit: options?.emit ?? (() => undefined),
    },
    feedback: {
      presence: options?.feedbackPresenceRuntime ?? {},
      style: { patch: () => undefined, suppress: () => undefined, clearPatch: () => undefined },
    },
    anatomy: {
      has: () => false,
      parts: () => [],
      partsOf: (_family: unknown, role: string) => options?.anatomyParts?.[role] ?? [],
      descendantsOf: options?.descendants ?? (() => []),
      order: {
        version: () => 1,
        parts: () => [],
        partsOf: (_family: unknown, role: string) => options?.anatomyParts?.[role] ?? [],
        indexOfSelf: () => options?.anatomySelfIndex ?? 0,
        prevOfSelf: () => null,
        nextOfSelf: () => null,
      },
    },
  } as unknown as RunHandle<any>;

  function mount(proto: Prototype, confirm = true) {
    enterActiveAsHookContext({
      def,
      rt: {} as never,
      facades: options?.facades ?? {},
      ports: {},
    });
    let renderFn: ReturnType<Prototype['setup']>;
    try {
      renderFn = proto.setup(def);
    } finally {
      exitActiveAsHookContext();
    }
    for (const cb of lifecycle.created) cb(run);
    if (confirm) for (const cb of lifecycle.mounted) cb(run);
    const prims = createRendererPrimitives();
    return {
      render: () =>
        renderFn?.({
          ...prims,
          read: { props: run.props, context: run.context, anatomy: run.anatomy },
        }),
      unmount: () => lifecycle.unmounted.forEach((cb) => cb(run)),
      remount: () => lifecycle.mounted.forEach((cb) => cb(run)),
      dispose: () => {
        for (const cb of lifecycle.unmounted) cb(run);
        for (const cb of lifecycle.beforeDispose) cb(run);
      },
    };
  }

  return {
    mount,
    exposes,
    events,
    globalEvents,
    claims,
    partSubscribers,
    rules,
    states,
    materialSlots,
    presentChanges,
    run,
    get updates() {
      return updates;
    },
  };
}
