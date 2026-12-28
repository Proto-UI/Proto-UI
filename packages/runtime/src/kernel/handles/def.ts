import {
  type DefHandle,
  type ProtoEventCallback,
  type RunHandle,
  type StyleHandle,
} from '@proto.ui/core';
import { getAsHookRuntime } from '@proto.ui/core/internal';
import { illegalPhase } from '../guard';
import type { RuleSpec, RuleFacade } from '@proto.ui/module-rule';
import type {
  EventListenerToken,
  EventTypeV0,
  ExposeEventSpec,
  HostEventListenerOptions,
  PropsBaseType,
} from '@proto.ui/types';
import type { ModuleOrchestratorFacadeView } from '../../orchestrator/module-orchestrator/types';
import type { FeedbackFacade } from '@proto.ui/module-feedback';
import type { PropsFacade } from '@proto.ui/module-props';
import type { EventChannelFacade } from '@proto.ui/module-event';
import type { ExposeEventFacade } from '@proto.ui/module-expose-event';
import type { StateFacade } from '@proto.ui/module-state';
import type { StateInteractionFacade } from '@proto.ui/module-state-interaction';
import type { StateAccessibilityFacade } from '@proto.ui/module-state-accessibility';
import type { ContextFacade } from '@proto.ui/module-context';
import { createExposeEventDeclaration, type ExposeFacade } from '@proto.ui/module-expose';
import type { AnatomyFacade } from '@proto.ui/module-anatomy';
import type { RuleMetaFacade } from '@proto.ui/module-rule-meta';
import { RuntimeEventCallbacks } from '../event';

export type LifecycleKind = 'created' | 'mounted' | 'updated' | 'unmounted' | 'beforeDispose';

export interface LifecycleRegistry<P extends PropsBaseType> {
  created: Array<(run: RunHandle<P>) => void>;
  mounted: Array<(run: RunHandle<P>) => void>;
  updated: Array<(run: RunHandle<P>) => void>;
  unmounted: Array<(run: RunHandle<P>) => void>;
  beforeDispose: Array<(run: RunHandle<P>) => void>;
}

export interface DefRuntimeState {
  getPhase(): 'setup' | 'render' | 'callback' | 'unknown';
  prototypeName: string;
}

export interface EventCallbacksSink<P extends PropsBaseType> {
  setEventCallbacks(callbacks: RuntimeEventCallbacks<P>): void;
}

export function createLifecycleRegistry<P extends PropsBaseType>(): LifecycleRegistry<P> {
  return { created: [], mounted: [], updated: [], unmounted: [], beforeDispose: [] };
}

export const createDefHandle = <P extends PropsBaseType, E = Record<string, unknown>>(
  st: DefRuntimeState,
  life: LifecycleRegistry<P>,
  rules: RuleFacade<P>,
  modules: ModuleOrchestratorFacadeView,
  eventSink?: EventCallbacksSink<P>
): DefHandle<P, E> => {
  const recordCaptured = (
    kind: 'props' | 'state' | 'context' | 'event' | 'feedback',
    entry: unknown
  ) => {
    const rt = getAsHookRuntime(def as object);
    rt?.recordCaptured(kind, entry);
  };
  const registerStateHandle = <H extends object>(handle: H): H => {
    const rt = getAsHookRuntime(def as object);
    rt?.registerStateName((handle as any)?.__stateName, (handle as any)?.__stateId);
    feedback.presence.registerSource(handle);
    feedback.motion.registerSource(handle);
    recordCaptured('state', handle);
    return handle;
  };

  const facades = modules.getFacades();
  const feedback = facades['feedback'] as FeedbackFacade;
  const props = facades['props'] as PropsFacade<P>;

  const state = facades['state'] as StateFacade;
  const stateInteraction = facades['state-interaction'] as StateInteractionFacade | undefined;
  const stateAccessibility = facades['state-accessibility'] as StateAccessibilityFacade | undefined;
  const context = facades['context'] as ContextFacade;
  const expose = facades['expose'] as ExposeFacade;
  const anatomy = facades['anatomy'] as AnatomyFacade | undefined;
  const meta = facades['rule-meta'] as RuleMetaFacade | undefined;

  const eventFacade = facades['event'] as EventChannelFacade;
  const exposeEventFacade = facades['expose-event'] as ExposeEventFacade;
  const eventCallbacks = new RuntimeEventCallbacks<P>();
  eventSink?.setEventCallbacks(eventCallbacks);

  const unregisterEvent = (token: EventListenerToken) => {
    const id = token?.id;
    if (typeof id === 'string' && id) {
      eventCallbacks.remove(id);
    }
    eventFacade.off(token);
  };

  const ensureSetup = (op: string) => {
    const phase = st.getPhase();
    if (phase !== 'setup') {
      illegalPhase(op, st.prototypeName, phase, `Use 'run' inside runtime callbacks, not 'def'.`);
    }
  };

  const captureFeedback = (off: () => void, disposeOp: string) => {
    recordCaptured('feedback', off);
    return () => {
      ensureSetup(disposeOp);
      off();
    };
  };

  const eventListener = (op: 'on' | 'onGlobal') =>
    ((
      type: EventTypeV0,
      cb: ProtoEventCallback<P, unknown>,
      options?: HostEventListenerOptions
    ) => {
      ensureSetup(`def.event.${op}`);
      const token = eventFacade[op](type as `host:${string}`, options);
      eventCallbacks.register(token.id, cb);
      recordCaptured('event', { token, off: () => unregisterEvent(token) });
      return token;
    }) as DefHandle<P>['event']['on'];

  const optionalSubscription =
    (op: 'trySubscribe' | 'trySubscribeAncestor'): DefHandle<P>['context']['trySubscribe'] =>
    (key, cb) => {
      ensureSetup(`def.context.${op}`);
      const off = cb
        ? context[op](key, (ctx, next, prev) => cb(ctx as RunHandle<P>, next, prev))
        : context[op](key);
      recordCaptured('context', cb ? { op, key, hasCallback: true, off } : { op, key, off });
      return off;
    };

  const lifecycle = (kind: LifecycleKind, op: string) => (cb: (run: RunHandle<P>) => void) => {
    ensureSetup(op);
    life[kind].push(cb);
  };

  const watchCallback =
    <V, I>(cb: (run: RunHandle<P>, next: V, prev: V, info: I) => void) =>
    (ctx: unknown, next: V, prev: V, info: I) =>
      cb(ctx as RunHandle<P>, next, prev, info);

  const def: DefHandle<P, E> = {
    lifecycle: {
      onCreated: lifecycle('created', 'def.lifecycle.onCreated'),
      onMounted: lifecycle('mounted', 'def.lifecycle.onMounted'),
      onUpdated: lifecycle('updated', 'def.lifecycle.onUpdated'),
      onUnmounted: lifecycle('unmounted', 'def.lifecycle.onUnmounted'),
      onBeforeDispose: lifecycle('beforeDispose', 'def.lifecycle.onBeforeDispose'),
    },

    props: {
      define(specMap) {
        ensureSetup(`def.props.define`);
        props.define(specMap);
        recordCaptured('props', { op: 'define', specMap });
      },
      setDefaults(partial) {
        ensureSetup(`def.props.setDefaults`);
        props.setDefaults(partial);
        recordCaptured('props', { op: 'setDefaults', partial });
      },

      // Wrap user callback so module-props does NOT depend on RunHandle type.
      watch(keys, cb) {
        ensureSetup(`def.props.watch`);
        const off = props.watch(keys, watchCallback(cb));
        recordCaptured('props', { op: 'watch', keys: [...keys], off });
        return off;
      },
      watchAll(cb) {
        ensureSetup(`def.props.watchAll`);
        const off = props.watchAll(watchCallback(cb));
        recordCaptured('props', { op: 'watchAll', off });
        return off;
      },
      watchRaw(keys, cb) {
        ensureSetup(`def.props.watchRaw`);
        const off = props.watchRaw(keys, watchCallback(cb));
        recordCaptured('props', { op: 'watchRaw', keys: [...keys], off });
        return off;
      },
      watchRawAll(cb) {
        ensureSetup(`def.props.watchRawAll`);
        const off = props.watchRawAll(watchCallback(cb));
        recordCaptured('props', { op: 'watchRawAll', off });
        return off;
      },
    },

    feedback: {
      presence: {
        owner() {
          ensureSetup('def.feedback.presence.owner');
          return feedback.presence.owner();
        },
      },
      material: {
        shader(declaration) {
          ensureSetup('def.feedback.material.shader');
          return captureFeedback(
            feedback.material.shader(declaration),
            'def.feedback.material.shader:dispose'
          );
        },
        declare(slot) {
          ensureSetup('def.feedback.material.declare');
          return captureFeedback(
            feedback.material.declare(slot),
            'def.feedback.material.declare:dispose'
          );
        },
        use(candidate) {
          ensureSetup('def.feedback.material.use');
          return captureFeedback(
            feedback.material.use(candidate),
            'def.feedback.material.use:dispose'
          );
        },
      },
      motion: {
        declareRoot: () => feedback.motion.declareRoot(),
      },
      style: {
        declareDecoration: () => {
          ensureSetup('def.feedback.style.declareDecoration');
          return feedback.style.declareDecoration();
        },
        to: (target) => {
          ensureSetup('def.feedback.style.to');
          return {
            use: (...handles) => {
              ensureSetup('def.feedback.style.to.use');
              return captureFeedback(
                feedback.style.to(target).use(...handles),
                'def.feedback.style.to.use:dispose'
              );
            },
          };
        },
        presence(declaration) {
          ensureSetup('def.feedback.style.presence');
          return captureFeedback(
            feedback.style.presence(declaration),
            'def.feedback.style.presence:dispose'
          );
        },
        transition(declaration) {
          ensureSetup('def.feedback.style.transition');
          return captureFeedback(
            feedback.style.transition(declaration),
            'def.feedback.style.transition:dispose'
          );
        },
        use: (...handles: StyleHandle[]) => {
          ensureSetup(`def.feedback.style.use`);
          return captureFeedback(feedback.style.use(...handles), `def.feedback.style.use:unUse`);
        },
      },
    },

    expose: (() => {
      const fn = (key: any, value: any) => {
        ensureSetup('def.expose');
        expose.expose(key as any, value as any);
        recordCaptured('context', { op: 'expose', key, value });
      };

      fn.event = (key: string, spec?: ExposeEventSpec) => {
        ensureSetup('def.expose.event');
        expose.expose(key, createExposeEventDeclaration(spec));
        exposeEventFacade.registerExposeEvent(key, spec);
        recordCaptured('event', { op: 'expose.event', key, spec });
      };

      fn.state = (key: string, handle: any) => {
        ensureSetup('def.expose.state');
        expose.expose(key, handle);
        recordCaptured('state', { op: 'expose.state', key, handle });
      };

      fn.value = (key: string, value: any) => {
        ensureSetup('def.expose.value');
        expose.expose(key, value);
        recordCaptured('context', { op: 'expose.value', key, value });
      };

      fn.method = (key: string, fnValue: any) => {
        ensureSetup('def.expose.method');
        expose.expose(key, fnValue);
        recordCaptured('context', { op: 'expose.method', key, fn: fnValue });
      };

      return fn;
    })(),

    rule: (spec: RuleSpec<P>) => {
      ensureSetup('def.rule');
      const handle = rules.rule(spec);
      recordCaptured('context', { op: 'rule', handle, off: () => handle.dispose() });
      return handle;
    },

    event: {
      on: eventListener('on'),
      onGlobal: eventListener('onGlobal'),
      off: (token) => {
        ensureSetup(`def.event.off`);
        unregisterEvent(token);
        recordCaptured('event', { op: 'off', token });
      },
    },

    state: {
      bool(semantic, defaultValue) {
        ensureSetup('def.state.bool');
        return registerStateHandle(state.bool(semantic, defaultValue));
      },
      fromInteraction(name) {
        ensureSetup('def.state.fromInteraction');
        if (!stateInteraction) {
          throw new Error(`[StateInteraction] module unavailable for state: ${String(name)}`);
        }
        return registerStateHandle(stateInteraction.get(name as any) as any);
      },
      fromAccessibility(name) {
        ensureSetup('def.state.fromAccessibility');
        if (!stateAccessibility) {
          throw new Error(`[StateAccessibility] module unavailable for state: ${String(name)}`);
        }
        return registerStateHandle(stateAccessibility.get(name as any) as any);
      },
      enum(semantic, defaultValue, spec) {
        ensureSetup('def.state.enum');
        return registerStateHandle(state.enum(semantic, defaultValue, spec));
      },
      string(semantic, defaultValue, spec) {
        ensureSetup('def.state.string');
        return registerStateHandle(state.string(semantic, defaultValue, spec));
      },
      numberRange(semantic, defaultValue, spec) {
        ensureSetup('def.state.numberRange');
        return registerStateHandle(state.numberRange(semantic, defaultValue, spec));
      },
      numberList(semantic, defaultValue) {
        ensureSetup('def.state.numberList');
        return registerStateHandle(state.numberList(semantic, defaultValue));
      },
      numberDiscrete(semantic, defaultValue, spec) {
        ensureSetup('def.state.numberDiscrete');
        return registerStateHandle(state.numberDiscrete(semantic, defaultValue, spec));
      },
    },

    context: {
      provide(key, defaultValue) {
        ensureSetup('def.context.provide');
        context.provide(key, defaultValue);
        recordCaptured('context', { op: 'provide', key });
      },
      subscribe(key, cb) {
        ensureSetup('def.context.subscribe');
        if (!cb) {
          const off = context.subscribe(key);
          recordCaptured('context', { op: 'subscribe', key, off });
          return off;
        }
        const off = context.subscribe(key, (ctx, next, prev) =>
          cb(ctx as RunHandle<P>, next, prev)
        );
        recordCaptured('context', { op: 'subscribe', key, hasCallback: true, off });
        return off;
      },
      trySubscribe: optionalSubscription('trySubscribe'),
      trySubscribeAncestor: optionalSubscription('trySubscribeAncestor'),
    },

    anatomy: {
      claim(family, decl) {
        ensureSetup('def.anatomy.claim');
        if (!anatomy) throw new Error(`[Anatomy] module unavailable`);
        anatomy.claim(family, decl);
      },
      subscribeParts(family, role, onChange) {
        ensureSetup('def.anatomy.subscribeParts');
        if (!anatomy) throw new Error(`[Anatomy] module unavailable`);
        return anatomy.subscribeParts(family, role, (ctx, parts) =>
          onChange(ctx as RunHandle<P>, parts)
        );
      },
    },

    meta: meta?.subscribe
      ? {
          subscribe(keys, onInvalidate) {
            ensureSetup('def.meta.subscribe');
            return meta.subscribe!(keys as any, onInvalidate);
          },
        }
      : undefined,
  };

  return def;
};
