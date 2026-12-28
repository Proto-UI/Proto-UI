import {
  resolveAdapterAuthoringPrototype,
  resolveRuntimeRootSurface,
  validateRootSurfaceTemplate,
  type AdapterAuthoringOptions,
  type RuntimeRootSurface,
  type WebShaderHostOptions,
} from '@proto.ui/adapter-base';
import {
  collectWebOwnedDecorationTargets,
  createWebOwnedDecorationStage,
  type WebOwnedDecorationStage,
} from '@proto.ui/adapter-base';
import type { EventPort } from '@proto.ui/module-event';
import type { FeedbackFacade, FeedbackPort } from '@proto.ui/module-feedback';
import { refreshVue2PortalDestination } from './runtime/modules';
import type { WebResidentMotionOptions } from '@proto.ui/adapter-base';
import {
  NATIVE_LINK_DECLARATION,
  resolveWebNativeLinkLocalName,
} from '@proto.ui/module-native-link';
import type { EffectsPort } from '@proto.ui/core';
import { createDeferredViewVisualSink, type VisualFeedbackSink } from '@proto.ui/module-feedback';
import { withoutInstanceAssociations } from '@proto.ui/adapter-base/internal/instance-associations';
import { normalizeVue2InstanceAssociations } from './instance-associations';
import { createVue2ArraySnapshot } from './observed';
import type { InstanceAssociations } from '@proto.ui/core';
import { IMAGE_VIEW_DECLARATION, resolveWebImageLocalName } from '@proto.ui/module-image-view';
import {
  equalOwnedTemplateBlueprint,
  getModuleDeclaration,
  type TemplateChildren,
  type Prototype,
  type ScrollProjectionPreference,
} from '@proto.ui/core';
import type {
  CommitSignal,
  RuntimeCheckpoint,
  RuntimeController,
  RuntimeLifecycleEvent,
} from '@proto.ui/runtime';
import {
  createEventGate,
  createDefaultWebColorSchemeSource,
  createDefaultWebPreferenceSource,
  createDefaultWebStyleSupportSource,
  createDefaultWebViewportSource,
  createScopedExposesReader,
  createViewEpochOwner,
  createWebProtoEventRouter,
  installViewVisibilityRule,
  PUI_VIEW_DETACHED_ATTR,
  PUI_VIEW_PENDING_ATTR,
  PUI_VIEW_REVEALING_ATTR,
  resolveOverlayLayerScheduler,
  type ProtoAdapterExposes,
  type ProtoAdapterProps,
  scheduleAfterWebLayout,
} from '@proto.ui/adapter-base';
import type { ExposeStateWebMode } from '@proto.ui/module-expose-state-web';
import {
  FILE_PICKER_DECLARATION,
  resolveWebFilePickerLocalName,
  resolveWebTextControlLocalName,
  TEXT_CONTROL_DECLARATION,
} from '@proto.ui/module-text-control';
import {
  createZIndexOverlayLayerScheduler,
  type OverlayLayerScheduler,
  type OverlayPort,
  type OverlayZIndexLayerSchedulerOptions,
} from '@proto.ui/module-overlay';
import type { RawPropsSource } from '@proto.ui/module-props';
import type {
  ColorSchemeInvalidationSource,
  PreferenceInvalidationSource,
  StyleSupportInvalidationSource,
  ViewportInvalidationSource,
} from '@proto.ui/module-rule-meta';
import { PropsBaseType } from '@proto.ui/types';

import {
  createDefaultWebMetaGetter as createDefaultMetaGetter,
  notifyPortalSubtreeReadiness,
  registerPortalViewReadiness,
  createWebTokenEffectsPort as createVue2EffectsPort,
  createWebHostSession as createVue2HostSession,
} from '@proto.ui/adapter-base';
import type {
  ProtoVue2Component,
  Vue2AdapterInstance,
  Vue2ComponentOptions,
  Vue2CreateElement,
  Vue2Runtime,
} from './types';
import {
  bindLogicalParent,
  bindLogicalEventTarget,
  createLogicalInstance,
  resolveLogicalTriggerEventRouteForTarget,
  isLogicalEventRouteCandidate,
  markProtoInstance,
  registerNativeFocusReadiness,
  isFocusTargetOwnerReady,
  subscribeFocusTargetOwnerReady,
  unbindProtoInstance,
  unbindLogicalEventTarget,
} from './platform/instance-tree';
import {
  createVue2Modules,
  createVue2OwnerModules,
  type FocusIntentState,
} from './runtime/modules';
import { renderTemplateToVue2 } from './template';

export { __VUE2_PROTO_INSTANCE } from './platform/instance-tree';

export type Vue2AdapterProps<Props extends PropsBaseType> = Props &
  PropsBaseType & {
    instanceAssociations?: InstanceAssociations;
    dir?: 'ltr' | 'rtl' | 'auto';
    class?: string | string[] | Record<string, boolean>;
    hostClass?: string | string[] | Record<string, boolean>;
    surfaceClass?: string | string[] | Record<string, boolean>;
    hostStyle?: Record<string, string> | string | Array<Record<string, string>>;
    surfaceStyle?: Record<string, string> | string | Array<Record<string, string>>;
    [key: `on${string}`]: unknown;
  };

export interface Vue2AdapterOptions<Props extends PropsBaseType> {
  /** Draft V2 host provider; one fresh sink per physical view. No provider means ordinary style. */
  createVisualSink?: (host: HTMLElement, effects: EffectsPort) => VisualFeedbackSink | null;
  /** Bind raw 0.4 prototypes and their children. Explicit bindAuthoring hosts take precedence. */
  authoring?: AdapterAuthoringOptions;
  residentMotion?: WebResidentMotionOptions;
  shader?: WebShaderHostOptions;
  schedule?: (task: () => void) => void;
  getProps?: (props: Vue2AdapterProps<Props>) => Partial<Props> | null | undefined;
  getMeta?: (key: string) => unknown;
  diagnostics?: {
    onLifecycleEvent?: (event: RuntimeLifecycleEvent) => void;
    /** @deprecated Use onLifecycleEvent. */
    onLifecycleCheckpoint?: (cp: RuntimeCheckpoint) => void;
  };
  exposeStateWebMode?: ExposeStateWebMode;
  scrollProjection?: ScrollProjectionPreference;
  autoUpdateOnPropsChange?: boolean;
  rootTag?: string;
  overlayLayer?:
    | (OverlayZIndexLayerSchedulerOptions & {
        scheduler?: OverlayLayerScheduler;
      })
    | undefined;
}

type Vue2InternalState<Props extends PropsBaseType> = {
  proto: Prototype<Props>;
  runtimeProto: Prototype<Props>;
  initOptions: {
    ownedDecoration?: boolean;
    schedule: (task: () => void) => void;
    getMeta: (key: string) => unknown;
    createVisualSink?: Vue2AdapterOptions<Props>['createVisualSink'];
    residentMotion?: WebResidentMotionOptions;
    shader?: WebShaderHostOptions;
    colorSchemeSource?: ColorSchemeInvalidationSource;
    preferenceSource?: PreferenceInvalidationSource;
    styleSupportSource?: StyleSupportInvalidationSource;
    viewportSource?: ViewportInvalidationSource;
    resolveDocMetaSources?: (doc?: Document | null) => {
      getMeta: (key: string) => unknown;
      colorSchemeSource?: ColorSchemeInvalidationSource;
      preferenceSource?: PreferenceInvalidationSource;
      styleSupportSource?: StyleSupportInvalidationSource;
      viewportSource?: ViewportInvalidationSource;
    };
    authoredChild?: (prototype: Prototype) => unknown;
    nativeControl?: boolean;
    rootSurface: RuntimeRootSurface;
    onLifecycleCheckpoint?: (cp: RuntimeCheckpoint) => void;
    onLifecycleEvent?: (event: RuntimeLifecycleEvent) => void;
    exposeStateWebMode?: ExposeStateWebMode;
    scrollProjection?: ScrollProjectionPreference;
    overlayLayerScheduler?: OverlayLayerScheduler;
  };
  instanceToken: ReturnType<typeof createLogicalInstance>;
  owner: ReturnType<typeof createViewEpochOwner<Props>>;
  rawPropsSource: RawPropsSource<Props> | null;
  controller: RuntimeController | null;
  eventGate: ReturnType<typeof createEventGate> | null;
  exposes: Record<string, unknown>;
  invoke: ((fn: () => void) => void) | null;
  scopedExposesReader: ReturnType<typeof createScopedExposesReader>;
  renderDecoration?: WebOwnedDecorationStage;
  viewGeneration: number;
  decorationView?: {
    stage: WebOwnedDecorationStage;
    blueprint: TemplateChildren;
    generation: number;
    root: HTMLElement | null;
    document: Document | null;
    caps: ReturnType<typeof createVue2HostSession<Props>>['caps'];
    session: ReturnType<typeof createVue2HostSession<Props>> | null;
    port: FeedbackPort;
    lease: object;
    committed: boolean;
  };
  pendingCommit: boolean;
  pendingSignal: CommitSignal | null;
  viewReady: boolean;
  /** Layout scheduler used by this view's first-reveal transition barrier. */
  revealSchedule: (task: () => void) => void;
  viewDisposed: boolean;
  terminalDisposed: boolean;
  activationVersion: number;
  hostActive: boolean;
  lastHostProps: Readonly<Record<string, unknown>> | null;
  subs: Set<() => void>;
  hostSession: ReturnType<typeof createVue2HostSession<Props>> | null;
  boundRoot: HTMLElement | null;
  lastInitRoot: HTMLElement | null;
  focusTargetReadyListeners: Set<() => void>;
  focusTargetRetryScheduled: boolean;
  focusTargetRetryCount: number;
  focusIntentState: FocusIntentState;
  focusIngressReady: boolean;
  propWatchDisposer: (() => void) | null;
};

function defaultGetProps<Props extends PropsBaseType>(
  props: Vue2AdapterProps<Props>,
  snapshot: (value: unknown) => unknown
): Partial<Props> {
  const {
    class: className,
    hostClass,
    surfaceClass,
    style,
    hostStyle,
    surfaceStyle,
    instanceAssociations,
    ...rest
  } = (props ?? {}) as any;
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (isFrameworkEventProp(key, value)) continue;
    filtered[key] = snapshot(value);
  }
  return filtered as Partial<Props>;
}

function shallowEqualHostProps(
  prev: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>
) {
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) return false;
  return prevKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(next, key) && Object.is(prev[key], next[key])
  );
}

const MAX_FOCUS_TARGET_RETRIES = 3;

export function createVue2Adapter(runtime: Vue2Runtime) {
  const sharedOverlayLayerScheduler = createZIndexOverlayLayerScheduler();
  const logicalOwnerKey = Symbol('@proto.ui/adapter-vue2/logical-owner');

  function AdaptToVue2<TProto extends Prototype<any, any>>(
    proto: TProto,
    opt: Vue2AdapterOptions<ProtoAdapterProps<TProto>> = {}
  ): ProtoVue2Component<TProto> {
    const { getProps: _getProps, rootTag: _rootTag, ...childOptions } = opt;
    const overlayLayerScheduler = resolveOverlayLayerScheduler(
      opt.overlayLayer,
      createZIndexOverlayLayerScheduler,
      sharedOverlayLayerScheduler
    );
    let childrenByPrototype: WeakMap<Prototype, ProtoVue2Component<Prototype>> | undefined;
    function authoredChild(declaration: Prototype): ProtoVue2Component<Prototype> {
      childrenByPrototype ??= new WeakMap();
      let child = childrenByPrototype.get(declaration);
      if (!child) {
        child = createComponent(declaration, childOptions, overlayLayerScheduler, authoredChild);
        childrenByPrototype.set(declaration, child);
      }
      return child;
    }
    return createComponent(proto, opt, overlayLayerScheduler, authoredChild);
  }

  function createComponent<TProto extends Prototype<any, any>>(
    proto: TProto,
    opt: Vue2AdapterOptions<ProtoAdapterProps<TProto>>,
    overlayLayerScheduler: OverlayLayerScheduler,
    authoredChild: (declaration: Prototype) => ProtoVue2Component<Prototype>
  ): ProtoVue2Component<TProto> {
    const runtimeProto = resolveAdapterAuthoringPrototype(proto, 'vue2', opt.authoring);
    type Props = ProtoAdapterProps<TProto>;
    const createVisualSink = opt.createVisualSink;
    const schedule = opt.schedule ?? ((task) => queueMicrotask(task));
    const initialDoc = typeof document === 'undefined' ? undefined : document;
    const getMeta = opt.getMeta ?? createDefaultMetaGetter(initialDoc);
    const colorSchemeSource = opt.getMeta
      ? undefined
      : createDefaultWebColorSchemeSource(getMeta, initialDoc);
    const preferenceSource = opt.getMeta
      ? undefined
      : createDefaultWebPreferenceSource(getMeta, initialDoc);
    const styleSupportSource = opt.getMeta
      ? undefined
      : createDefaultWebStyleSupportSource(getMeta, initialDoc);
    const viewportSource = opt.getMeta
      ? undefined
      : createDefaultWebViewportSource(getMeta, initialDoc);
    const resolveDocMetaSources = (doc?: Document | null) => {
      if (opt.getMeta || !doc || doc === initialDoc) {
        return {
          getMeta,
          colorSchemeSource,
          preferenceSource,
          styleSupportSource,
          viewportSource,
        };
      }
      const docGetMeta = createDefaultMetaGetter(doc);
      return {
        getMeta: docGetMeta,
        colorSchemeSource: createDefaultWebColorSchemeSource(docGetMeta, doc),
        preferenceSource: createDefaultWebPreferenceSource(docGetMeta, doc),
        styleSupportSource: createDefaultWebStyleSupportSource(docGetMeta, doc),
        viewportSource: createDefaultWebViewportSource(docGetMeta, doc),
      };
    };
    const exposeStateWebMode = opt.exposeStateWebMode;
    const scrollProjection = opt.scrollProjection;
    const autoUpdate = opt.autoUpdateOnPropsChange ?? true;
    const textControl = getModuleDeclaration(proto, TEXT_CONTROL_DECLARATION)?.config;
    const textControlRootTag = textControl
      ? resolveWebTextControlLocalName(textControl)
      : undefined;
    const imageView = getModuleDeclaration(proto, IMAGE_VIEW_DECLARATION)?.config;
    const imageViewRootTag = imageView ? resolveWebImageLocalName() : undefined;
    const filePicker = getModuleDeclaration(proto, FILE_PICKER_DECLARATION)?.config;
    const filePickerRootTag = filePicker ? resolveWebFilePickerLocalName(filePicker) : undefined;
    const nativeLink = getModuleDeclaration(proto, NATIVE_LINK_DECLARATION)?.config;
    const nativeLinkRootTag = nativeLink ? resolveWebNativeLinkLocalName() : undefined;
    if (
      [textControlRootTag, imageViewRootTag, filePickerRootTag, nativeLinkRootTag].filter(Boolean)
        .length > 1
    ) {
      throw new Error(
        '[Vue2 Adapter] text-control, image-view, file-picker and native-link declarations cannot share a root.'
      );
    }
    const declaredRootTag =
      textControlRootTag ?? imageViewRootTag ?? filePickerRootTag ?? nativeLinkRootTag;
    if (declaredRootTag && opt.rootTag && opt.rootTag !== declaredRootTag) {
      throw new Error(
        `[Vue2 Adapter] rootTag conflicts with the static ${textControlRootTag ? 'text-control' : imageViewRootTag ? 'image-view' : filePickerRootTag ? 'file-picker' : 'native-link'} declaration.`
      );
    }
    const hasNativeControl = Boolean(textControlRootTag || imageViewRootTag || filePickerRootTag);
    const rootSurface = resolveRuntimeRootSurface(runtimeProto, 'vue2', {
      rootTag: opt.rootTag,
      nativeTag: declaredRootTag,
    });
    if (!rootSurface)
      throw new TypeError(
        '[RootSurface] vue2: standalone Prototype requires explicit rootSurface.'
      );
    const rootTag = rootSurface.tag;
    if (opt.rootTag !== undefined && opt.rootTag !== rootTag)
      throw new TypeError(
        `[RootSurface] vue2: rootTag conflicts with ${rootSurface.contract.resolution.kind}(${rootTag}).`
      );
    const ownedDecoration =
      !declaredRootTag &&
      ![
        'input',
        'img',
        'textarea',
        'select',
        'a',
        'br',
        'hr',
        'area',
        'base',
        'embed',
        'link',
        'meta',
        'param',
        'source',
        'track',
        'wbr',
      ].includes(rootTag);

    const createState = (): Vue2InternalState<Props> => {
      const state = {
        proto,
        runtimeProto,
        initOptions: {
          ownedDecoration,
          createVisualSink: createVisualSink,
          residentMotion: opt.residentMotion,
          shader: opt.shader,
          schedule,
          getMeta,
          colorSchemeSource,
          preferenceSource,
          styleSupportSource,
          viewportSource,
          resolveDocMetaSources,
          authoredChild,
          nativeControl: hasNativeControl,
          rootSurface,
          onLifecycleCheckpoint: opt.diagnostics?.onLifecycleCheckpoint,
          onLifecycleEvent: opt.diagnostics?.onLifecycleEvent,
          exposeStateWebMode,
          scrollProjection,
          overlayLayerScheduler,
        },
        instanceToken: createLogicalInstance(proto as Prototype<any>),
        owner: createViewEpochOwner<Props>({ prototypeName: proto.name }),
        rawPropsSource: null,
        controller: null,
        eventGate: null,
        exposes: {},
        invoke: null,
        scopedExposesReader: null as unknown as ReturnType<typeof createScopedExposesReader>,
        viewGeneration: 0,
        pendingCommit: false,
        pendingSignal: null,
        viewReady: false,
        revealSchedule: schedule,
        viewDisposed: false,
        terminalDisposed: false,
        activationVersion: 0,
        hostActive: true,
        lastHostProps: null,
        subs: new Set(),
        hostSession: null,
        boundRoot: null,
        lastInitRoot: null,
        focusTargetReadyListeners: new Set(),
        focusTargetRetryScheduled: false,
        focusTargetRetryCount: 0,
        focusIntentState: {},
        focusIngressReady: false,
        propWatchDisposer: null,
      } as Vue2InternalState<Props>;
      state.scopedExposesReader = createScopedExposesReader(() => state.invoke);
      return state;
    };

    const options: Vue2ComponentOptions<TProto> = {
      name: toVue2ComponentName(proto.name),
      inheritAttrs: false,
      inject: {
        __puiLogicalParent: {
          from: logicalOwnerKey,
          default: null,
        },
      },
      props: {
        instanceAssociations: { type: Object, default: undefined },
        hostClass: { type: [String, Array, Object], default: undefined },
        surfaceClass: { type: [String, Array, Object], default: undefined },
        hostStyle: { type: [String, Array, Object], default: undefined },
        surfaceStyle: { type: [String, Array, Object], default: undefined },
      },
      beforeCreate() {
        (this as any).__pui = createState();
      },
      data() {
        const state = getState<Props>(this);
        bindLogicalParent(
          state.instanceToken,
          ((this as any).__puiLogicalParent ?? null) as ReturnType<
            typeof createLogicalInstance
          > | null,
          { authority: 'owner' }
        );
        return {
          __puiShouldExist: false,
          __puiRenderChildren: null,
          __puiHostTokens: [] as string[],
          __puiCommitVersion: 0,
          __puiViewReady: false,
        };
      },
      provide() {
        return {
          [logicalOwnerKey]: getState<Props>(this).instanceToken,
        };
      },
      created() {
        const vm = this;
        const state = getState<Props>(vm);
        const snapshot = createVue2ArraySnapshot(vue2Observable(vm));
        const getProps =
          opt.getProps ?? ((input: Vue2AdapterProps<Props>) => defaultGetProps(input, snapshot));
        const rawPropsSource: RawPropsSource<Props> = {
          debugName: `${proto.name}#raw-props`,
          emptyStringIsTrue: true,
          get() {
            const nextProps = getProps(collectAdapterInput<Props>(vm));
            return withoutInstanceAssociations(nextProps) as Readonly<Props & PropsBaseType>;
          },
          subscribe(cb) {
            state.subs.add(cb);
            return () => state.subs.delete(cb);
          },
        };
        state.rawPropsSource = rawPropsSource;
        state.lastHostProps = rawPropsSource.get();

        const createHostSession = (
          wiring: Parameters<typeof createVue2HostSession<Props>>[0]['wiring'],
          initialMount: 'eager' | 'manual'
        ) =>
          createVue2HostSession({
            proto: runtimeProto,
            schedule,
            rawPropsSource,
            getInstanceAssociations: () => readVue2InstanceAssociations(vm),
            viewOperations: { capture: () => state.owner.captureViewOperation() },
            wiring,
            eventGate: {
              disable: () => state.eventGate?.disable(),
              dispose: () => state.owner.disposeView(),
            },
            router: {
              dispose: () => state.owner.disposeView(),
            },
            onLifecycleCheckpoint: opt.diagnostics?.onLifecycleCheckpoint,
            onLifecycleEvent: (event) => {
              opt.diagnostics?.onLifecycleEvent?.(event);
              trackFocusIngress(vm, event);
            },
            onCommit: (children, signal, caps) => {
              stageVue2Decoration(vm, children, caps);
              state.pendingCommit = true;
              state.pendingSignal = signal;
              setVmField(vm, '__puiRenderChildren', children);
              setVmField(vm, '__puiCommitVersion', ((vm as any).__puiCommitVersion ?? 0) + 1);
              forceUpdate(vm);
              const commitVersion = (vm as any).__puiCommitVersion;
              afterVueCommit(runtime, vm, () => finishPendingCommit(vm, commitVersion));
            },
            onAfterUnmount: () => {
              state.scopedExposesReader.invalidate();
              state.invoke = null;
              state.hostSession = null;
              state.controller = null;
              state.exposes = {};
              setVmField(vm, '__puiHostTokens', []);
            },
            initialMount,
          });

        const ownerModules = createVue2OwnerModules({
          ownedDecoration,
          instanceToken: state.instanceToken,
          emit: (key, payload, options) => {
            emitVue2(vm, key, payload, options);
          },
          rawPropsSource,
          getMeta,
          colorSchemeSource,
          preferenceSource,
          styleSupportSource,
          viewportSource,
          setExposes: (record) => {
            state.exposes = record;
          },
          runInCallbackScope: (fn) => {
            const invoke = state.invoke;
            if (invoke) invoke(fn);
            else fn();
          },
          overlayLayerScheduler,
        });

        state.hostSession = state.owner.initialize({
          modules: ownerModules,
          createSession: (wiring) => createHostSession(wiring, 'manual'),
          onViewIntent: (snapshot) => {
            setShouldExist(runtime, vm, snapshot.present);
          },
        }) as ReturnType<typeof createVue2HostSession<Props>>;
        state.controller = state.hostSession.controller as RuntimeController;
        state.invoke = state.hostSession.invokeInCallbackScope;
        setShouldExist(runtime, vm, state.hostSession.viewIntent.getSnapshot().present);

        if (typeof vm.$watch === 'function') {
          state.propWatchDisposer = vm.$watch(
            () => collectAdapterInput<Props>(vm),
            () => notifyPropsChange(vm, autoUpdate),
            { deep: true }
          );
        }
      },
      mounted() {
        const rootEl = getRootElement(this);
        if (rootEl) installViewVisibilityRule(rootEl.ownerDocument);
        if ((this as any).__puiShouldExist) {
          initSession(runtime, this, proto, {
            ownedDecoration,
            createVisualSink: createVisualSink,
            residentMotion: opt.residentMotion,
            shader: opt.shader,
            schedule,
            getMeta,
            colorSchemeSource,
            preferenceSource,
            styleSupportSource,
            viewportSource,
            exposeStateWebMode,
            scrollProjection,
            overlayLayerScheduler,
          });
        }
        afterVueCommit(runtime, this, () => notifyFocusTargetReady(this));
      },
      updated() {
        notifyPropsChange(this, autoUpdate);
        const target = getRootElement(this);
        if (target) {
          installViewVisibilityRule(target.ownerDocument);
          refreshVue2PortalDestination(target);
        }
        const state = getState<Props>(this);
        if (target && target !== state.lastInitRoot && (this as any).__puiShouldExist) {
          afterVueCommit(runtime, this, () => {
            if (getRootElement(this) === target && (this as any).__puiShouldExist) {
              initSession(runtime, this, proto, {
                ownedDecoration,
                createVisualSink: createVisualSink,
                residentMotion: opt.residentMotion,
                shader: opt.shader,
                schedule,
                getMeta,
                colorSchemeSource,
                preferenceSource,
                styleSupportSource,
                viewportSource,
                exposeStateWebMode,
                scrollProjection,
                overlayLayerScheduler,
              });
            }
          });
        }
        if (!state.viewReady || !target?.isConnected) return;
        notifyFocusTargetReady(this);
        afterVueCommit(runtime, this, () => {
          if (getRootElement(this) !== target) return;
          notifyFocusTargetReady(this);
          // A retained focus request inside a portal subtree is satisfied by a
          // readiness replay of its own view, not by this owner's view. An
          // ordinary update is the only host commit a Visibility transition
          // endpoint produces, so it must also reach portal descendants.
          // finishPendingCommit applies the same projection guard.
          notifyPortalSubtreeReadiness(target, () => {
            const current = getState<Props>(this);
            return (
              getRootElement(this) === target &&
              current.boundRoot === target &&
              current.viewReady &&
              !current.viewDisposed &&
              !current.terminalDisposed &&
              current.hostActive &&
              (this as any).__puiShouldExist &&
              current.owner.hasView
            );
          });
        });
      },
      activated() {
        const state = getState<Props>(this);
        state.hostActive = true;
        const activationVersion = ++state.activationVersion;
        afterVueCommit(runtime, this, () => {
          if (
            state.terminalDisposed ||
            activationVersion !== state.activationVersion ||
            !(this as any).__puiShouldExist
          )
            return;
          initSession(runtime, this, proto, {
            ownedDecoration,
            createVisualSink: createVisualSink,
            residentMotion: opt.residentMotion,
            shader: opt.shader,
            schedule,
            getMeta,
            colorSchemeSource,
            preferenceSource,
            styleSupportSource,
            viewportSource,
            exposeStateWebMode,
            scrollProjection,
            overlayLayerScheduler,
          });
        });
      },
      deactivated() {
        const state = getState<Props>(this);
        state.hostActive = false;
        state.activationVersion += 1;
        setViewReady(this, false);
        // A deactivated KeepAlive root must not keep a stale first-reveal guard
        // that its next activation epoch would inherit.
        getRootElement(this)?.removeAttribute(PUI_VIEW_REVEALING_ATTR);
        getRootElement(this)?.setAttribute(PUI_VIEW_PENDING_ATTR, '');
        try {
          if (state.owner.hasView) return state.owner.detachView();
        } finally {
          // A failed old release must not strand the cached KeepAlive root.
          // A synchronously attached replacement owns its own init marker.
          if (!state.owner.hasView) state.lastInitRoot = null;
        }
      },
      beforeDestroy() {
        const state = getState<Props>(this);
        state.terminalDisposed = true;
        state.activationVersion += 1;
        state.propWatchDisposer?.();
        state.propWatchDisposer = null;
        // Runtime State disconnect observers still release exposed subscriptions.
        // The session's onAfterUnmount invalidates exposes after that cleanup.
        try {
          // Vue 2 observes returned lifecycle promises and reports rejection
          // through errorCaptured / config.errorHandler, preserving the error.
          return state.owner.dispose();
        } finally {
          state.lastInitRoot = null;
        }
      },
      methods: {
        update() {
          getState<Props>(this).controller?.update();
        },
        getExposes() {
          const state = getState<Props>(this);
          return state.scopedExposesReader.read(state.exposes ?? {}) as ProtoAdapterExposes<TProto>;
        },
        invokeInCallbackScope(fn: () => void) {
          getState<Props>(this).invoke?.(fn);
        },
      },
      render(h: Vue2CreateElement) {
        const state = getState<Props>(this);
        const present = !!(this as any).__puiShouldExist;
        const overlayPort = state.owner.session?.caps.getPort<OverlayPort>('overlay');
        // Keep closed overlay hosts and authored children mounted so collection
        // items can register before the first open. The shared detached rule
        // removes the subtree from paint, accessibility, and tab order.
        const retainsChildren = overlayPort?.hasPresenceBinding() === true;
        const detached = !present && retainsChildren;
        if (!present && !detached) return (h as any)();

        const slotNodes = normalizeSlotNodes((this.$slots ?? {}).default);
        const renderRuntime = { h };
        const rendered =
          present && (!retainsChildren || ((this as any).__puiCommitVersion ?? 0) > 0)
            ? renderTemplateToVue2(renderRuntime, (this as any).__puiRenderChildren, {
                authoredChild,
                slot: slotNodes,
                decoration: state.renderDecoration,
                nativeControl: hasNativeControl,
              })
            : slotNodes;
        validateRootSurfaceTemplate(
          rootSurface,
          (this as any).__puiRenderChildren ?? null,
          hasNativeControl
        );
        const rootChildren = normalizeVue2Children(rendered);
        const attrs = this.$attrs ?? {};
        const hostDirection = attrs.dir ?? (this as any).dir;

        return h(
          rootTag,
          {
            ref: '__puiRoot',
            class: mergeHostClass([
              (this as any).surfaceClass,
              (this as any).hostClass,
              getVNodeStaticClass(this),
              getVNodeClass(this),
              attrs.class,
            ]),
            style: mergeHostStyle([
              (this as any).surfaceStyle,
              (this as any).hostStyle,
              getVNodeStaticStyle(this),
              getVNodeStyle(this),
              attrs.style,
            ]),
            attrs: {
              ...(filePickerRootTag ? { type: 'file' } : {}),
              // An absent VNode attr must not claim consumer-owned native direction.
              ...(hostDirection === undefined ? {} : { dir: hostDirection }),
              'data-pui-root': '',
              'data-pui-root-layout': rootSurface.display,
              [PUI_VIEW_DETACHED_ATTR]: detached ? '' : undefined,
              [PUI_VIEW_PENDING_ATTR]: state.viewReady ? undefined : '',
              ...(createVisualSink
                ? {}
                : { 'data-pui-style': serializeStyleTokens((this as any).__puiHostTokens ?? []) }),
              'data-demo-ref': attrs['data-demo-ref'] as string | undefined,
            },
          },
          rootChildren as any
        );
      },
    };

    return (runtime.extend ? runtime.extend(options) : options) as ProtoVue2Component<TProto>;
  }

  return AdaptToVue2;
}

function getState<Props extends PropsBaseType>(
  vm: Vue2AdapterInstance<Prototype<Props>> | any
): Vue2InternalState<Props> {
  const state = vm.__pui as Vue2InternalState<Props> | undefined;
  if (!state) throw new Error('[Vue2 Adapter] internal state is not initialized.');
  return state;
}

function toVue2ComponentName(name: string) {
  const safeName = name.replace(/[^A-Za-z0-9_-]/g, '-').replace(/^-+/, '');
  return `Proto-${safeName || 'prototype'}`;
}

function collectAdapterInput<Props extends PropsBaseType>(
  vm: Vue2AdapterInstance<Prototype<Props>> | any
): Vue2AdapterProps<Props> {
  return {
    ...(vm.$attrs ?? {}),
    class: mergeHostClass([getVNodeStaticClass(vm), getVNodeClass(vm), vm.$attrs?.class]),
    hostClass: vm.hostClass,
    surfaceClass: vm.surfaceClass,
    hostStyle: vm.hostStyle,
    surfaceStyle: vm.surfaceStyle,
    instanceAssociations: vm.instanceAssociations,
  } as Vue2AdapterProps<Props>;
}

function setShouldExist(runtime: Vue2Runtime, vm: any, present: boolean) {
  const state = getState(vm);
  if (state.terminalDisposed) return;
  const prev = !!vm.__puiShouldExist;
  setVmField(vm, '__puiShouldExist', present);
  if (present) {
    if (!prev) setViewReady(vm, false);
    afterVueCommit(runtime, vm, () => {
      if (vm.__puiShouldExist) {
        initSession(runtime, vm, null, null);
      }
    });
    return;
  }
  state.eventGate?.disable?.();
  try {
    if (state.owner.hasView) void state.owner.detachView();
  } finally {
    // A callback can restore presence while the old view is being released.
    if (!vm.__puiShouldExist && !state.owner.hasView) {
      state.lastInitRoot = null;
      setVmField(vm, '__puiHostTokens', []);
      setViewReady(vm, false);
    }
  }
}

function initSession<Props extends PropsBaseType>(
  runtime: Vue2Runtime,
  vm: Vue2AdapterInstance<Prototype<Props>> | any,
  proto: Prototype<Props> | null,
  options: {
    ownedDecoration?: boolean;
    schedule: (task: () => void) => void;
    getMeta: (key: string) => unknown;
    createVisualSink?: Vue2AdapterOptions<Props>['createVisualSink'];
    residentMotion?: WebResidentMotionOptions;
    shader?: WebShaderHostOptions;
    colorSchemeSource?: ColorSchemeInvalidationSource;
    preferenceSource?: PreferenceInvalidationSource;
    styleSupportSource?: StyleSupportInvalidationSource;
    viewportSource?: ViewportInvalidationSource;
    resolveDocMetaSources?: Vue2InternalState<Props>['initOptions']['resolveDocMetaSources'];
    onLifecycleCheckpoint?: (cp: RuntimeCheckpoint) => void;
    onLifecycleEvent?: (event: RuntimeLifecycleEvent) => void;
    exposeStateWebMode?: ExposeStateWebMode;
    scrollProjection?: ScrollProjectionPreference;
    overlayLayerScheduler?: OverlayLayerScheduler;
  } | null
) {
  const state = getState<Props>(vm);
  if (state.terminalDisposed || !state.hostActive) return;
  const rootEl = getRootElement(vm);
  if (!rootEl || rootEl === state.lastInitRoot) return;
  installViewVisibilityRule(rootEl.ownerDocument);
  if (!state.rawPropsSource) return;
  const targetProto = proto ?? getLogicalProtoFromState<Props>(state);
  const targetOptions = options ?? getInitOptionsFromState<Props>(state);
  if (!targetProto || !targetOptions) return;

  state.lastInitRoot = rootEl;
  try {
    markProtoInstance(rootEl, targetProto as Prototype<any>, state.instanceToken);
  } catch (error) {
    // Marker publication can replay focus before this view has a disposer.
    // Roll back this root only; a reentrant replacement owns its own binding.
    try {
      unbindProtoInstance(state.instanceToken, rootEl);
    } catch {
      /* original error wins */
    }
    if (state.lastInitRoot === rootEl) state.lastInitRoot = null;
    throw error;
  }
  state.boundRoot = rootEl;

  const eventGate = createEventGate();
  state.eventGate = eventGate;

  const eventPort = state.hostSession?.caps.getPort<EventPort>('event');
  const router = createWebProtoEventRouter({
    rootRegistrations: eventPort,
    globalKeyDown: eventPort?.hasGlobalRegistration?.('key.down') !== false,
    globalKeyUp: eventPort?.hasGlobalRegistration?.('key.up') !== false,
    rootEl,
    instanceToken: state.instanceToken,
    resolveSemanticEventRoute: resolveLogicalTriggerEventRouteForTarget,
    isSemanticEventRouteCandidate: isLogicalEventRouteCandidate,
    globalEl:
      rootEl.ownerDocument?.defaultView ?? (typeof window === 'undefined' ? rootEl : window),
    isEnabled: () => eventGate.isEnabled?.() ?? true,
  });
  bindLogicalEventTarget(state.instanceToken, router.rootTarget);
  state.viewDisposed = false;
  const physicalGeneration = ++state.viewGeneration;
  let viewDisposed = false;
  let ownedVisualStyle: string | null = null;
  let focusRetryGeneration = 0;
  let releaseRequestedTargetReady: (() => void) | undefined;
  const releaseNativeReadiness = registerNativeFocusReadiness(
    state.instanceToken,
    {
      isReady: () =>
        !viewDisposed &&
        state.viewReady &&
        state.focusIngressReady &&
        !state.terminalDisposed &&
        state.hostActive &&
        vm.__puiShouldExist &&
        eventGate.isEnabled() &&
        getRootElement(vm) === rootEl &&
        rootEl.isConnected &&
        !rootEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`) &&
        !rootEl.closest(`[${PUI_VIEW_PENDING_ATTR}]`) &&
        rootEl.ownerDocument?.defaultView?.getComputedStyle?.(rootEl)?.visibility !== 'hidden',
      subscribe: (listener) => {
        state.focusTargetReadyListeners.add(listener);
        return () => state.focusTargetReadyListeners.delete(listener);
      },
    },
    { deferPublication: true }
  );
  const releasePortalReadiness = registerPortalViewReadiness(rootEl, () => {
    if (
      !viewDisposed &&
      !state.terminalDisposed &&
      state.hostActive &&
      state.viewGeneration === physicalGeneration &&
      state.boundRoot === rootEl &&
      state.eventGate === eventGate &&
      getRootElement(vm) === rootEl
    )
      notifyFocusTargetReady(vm);
  });
  const disposeView = () => {
    if (viewDisposed) return;
    viewDisposed = true;
    state.viewDisposed = true;
    if (state.viewGeneration === physicalGeneration) state.viewGeneration += 1;
    if (state.decorationView?.generation === physicalGeneration) {
      state.decorationView.stage.retire();
      state.decorationView = undefined;
    }
    const releases = [
      releasePortalReadiness,
      () => {
        // A retired physical epoch must not leave a first-reveal transition
        // guard on an element a later epoch can adopt unchanged.
        rootEl.removeAttribute(PUI_VIEW_REVEALING_ATTR);
      },
      () => {
        if (ownedVisualStyle !== null && rootEl.getAttribute('data-pui-style') === ownedVisualStyle)
          rootEl.removeAttribute('data-pui-style');
      },
      () => eventGate.disable(),
      () => eventGate.dispose(),
      () => {
        const release = releaseRequestedTargetReady;
        releaseRequestedTargetReady = undefined;
        release?.();
      },
      () => unbindLogicalEventTarget(state.instanceToken, router.rootTarget),
      () => router.dispose(),
      () => unbindProtoInstance(state.instanceToken, rootEl),
      () => {
        if (state.boundRoot === rootEl) state.boundRoot = null;
        if (state.eventGate === eventGate) {
          state.eventGate = null;
          state.focusTargetRetryScheduled = false;
        }
      },
      // Publish invalidation after releasing old bindings. A pending request
      // can synchronously call user-controlled focus and throw here.
      releaseNativeReadiness,
      () => {
        state.lastInitRoot = null;
      },
    ];
    let failed = false;
    let firstError: unknown;
    for (const release of releases) {
      try {
        release();
      } catch (error) {
        if (!failed) {
          failed = true;
          firstError = error;
        }
      }
    }
    if (failed) throw firstError;
  };

  const effectsPort = createVue2EffectsPort((tokens) => {
    if (viewDisposed || getRootElement(vm) !== rootEl) return;
    setVmField(vm, '__puiHostTokens', tokens);
    forceUpdate(vm);
    if (viewDisposed || getRootElement(vm) !== rootEl) return;
    // The VNode omits this owned attribute, including its undefined key: Vue 2
    // otherwise removes it again on a later unrelated framework update.
    if (targetOptions.createVisualSink) {
      ownedVisualStyle = serializeStyleTokens(tokens) ?? null;
      if (ownedVisualStyle === null) rootEl.removeAttribute('data-pui-style');
      else if (rootEl.getAttribute('data-pui-style') !== ownedVisualStyle)
        rootEl.setAttribute('data-pui-style', ownedVisualStyle);
    }
  });

  const docMeta = state.initOptions.resolveDocMetaSources?.(rootEl.ownerDocument) ?? {
    getMeta: targetOptions.getMeta,
    colorSchemeSource: targetOptions.colorSchemeSource,
    preferenceSource: targetOptions.preferenceSource,
    styleSupportSource: targetOptions.styleSupportSource,
    viewportSource: targetOptions.viewportSource,
  };

  const modules = createVue2Modules({
    ownedDecoration: targetOptions.ownedDecoration,
    el: rootEl,
    instanceToken: state.instanceToken,
    router,
    emit: (key, payload, eventOptions) => {
      emitVue2(vm, key, payload, eventOptions);
    },
    rawPropsSource: state.rawPropsSource,
    effectsPort,
    residentMotion: targetOptions.residentMotion,
    shader: targetOptions.shader,
    visualFeedbackSink: targetOptions.createVisualSink
      ? createDeferredViewVisualSink(
          () => targetOptions.createVisualSink!(rootEl, effectsPort),
          (frame) => {
            effectsPort.queueStyle({ ...frame.style, tokens: [...frame.style.tokens] });
            effectsPort.requestFlush();
          }
        )
      : undefined,
    getMeta: docMeta.getMeta,
    colorSchemeSource: docMeta.colorSchemeSource,
    preferenceSource: docMeta.preferenceSource,
    styleSupportSource: docMeta.styleSupportSource,
    viewportSource: docMeta.viewportSource,
    exposeStateWebMode: targetOptions.exposeStateWebMode,
    scrollProjection: targetOptions.scrollProjection,
    setExposes: (record) => {
      state.exposes = record;
    },
    runInCallbackScope: (fn) => {
      const invoke = state.invoke;
      if (invoke) {
        invoke(fn);
        return;
      }
      fn();
    },
    isViewReady: () =>
      state.viewReady &&
      !viewDisposed &&
      !getRootElement(vm)?.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
    isEntryAcquisitionReady: (target) => {
      releaseRequestedTargetReady?.();
      releaseRequestedTargetReady = undefined;
      if (isFocusTargetOwnerReady(target)) return true;
      releaseRequestedTargetReady = subscribeFocusTargetOwnerReady(target, () => {
        if (viewDisposed) return;
        releaseRequestedTargetReady?.();
        releaseRequestedTargetReady = undefined;
        notifyFocusTargetReady(vm);
      });
      return false;
    },
    getCurrentElement: () => getRootElement(vm),
    subscribeTargetReady: (listener) => {
      state.focusTargetReadyListeners.add(listener);
      return () => state.focusTargetReadyListeners.delete(listener);
    },
    focusIntentState: state.focusIntentState,
    onFocusIntent: () => {
      state.focusTargetRetryCount = 0;
      focusRetryGeneration += 1;
      state.focusTargetRetryScheduled = false;
    },
    onFocusPendingReleased: () => {
      focusRetryGeneration += 1;
      state.focusTargetRetryScheduled = false;
      const release = releaseRequestedTargetReady;
      releaseRequestedTargetReady = undefined;
      release?.();
    },
    onFocusAcquired: () => {
      state.focusTargetRetryCount = 0;
      // Completion retires queued work for this intent in the current view.
      focusRetryGeneration += 1;
      state.focusTargetRetryScheduled = false;
      releaseRequestedTargetReady?.();
      releaseRequestedTargetReady = undefined;
    },
    retryTargetReady: () => {
      if (
        state.focusTargetRetryScheduled ||
        state.focusTargetRetryCount >= MAX_FOCUS_TARGET_RETRIES
      ) {
        return;
      }
      state.focusTargetRetryScheduled = true;
      state.focusTargetRetryCount += 1;
      const generation = focusRetryGeneration;
      scheduleAfterWebLayout(
        getRootElement(vm),
        () => {
          if (viewDisposed || generation !== focusRetryGeneration) return;
          state.focusTargetRetryScheduled = false;
          notifyFocusTargetReady(vm);
        },
        targetOptions.schedule
      );
    },
    overlayLayerScheduler: targetOptions.overlayLayerScheduler,
  });

  state.hostSession = state.owner.attachView({
    modules,
    disposeView,
    isViewAdmitted: () =>
      !viewDisposed &&
      getRootElement(vm) === rootEl &&
      rootEl.isConnected &&
      !rootEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
    createSession: (wiring) =>
      createVue2HostSession({
        proto: state.runtimeProto,
        schedule: targetOptions.schedule,
        rawPropsSource: state.rawPropsSource!,
        getInstanceAssociations: () => readVue2InstanceAssociations(vm),
        viewOperations: { capture: () => state.owner.captureViewOperation() },
        wiring,
        eventGate: {
          disable: () => state.eventGate?.disable(),
          dispose: () => state.owner.disposeView(),
        },
        router: {
          dispose: () => state.owner.disposeView(),
        },
        onCommit: (children, signal, caps) => {
          stageVue2Decoration(vm, children, caps);
          state.pendingCommit = true;
          state.pendingSignal = signal;
          setVmField(vm, '__puiRenderChildren', children);
          setVmField(vm, '__puiCommitVersion', (vm.__puiCommitVersion ?? 0) + 1);
          forceUpdate(vm);
          const commitVersion = vm.__puiCommitVersion;
          afterVueCommit(runtime, vm, () => finishPendingCommit(vm, commitVersion));
        },
        onLifecycleCheckpoint: targetOptions.onLifecycleCheckpoint,
        onLifecycleEvent: (event) => {
          targetOptions.onLifecycleEvent?.(event);
          trackFocusIngress(vm, event);
        },
        onAfterUnmount: () => {
          state.scopedExposesReader.invalidate();
          state.invoke = null;
          state.hostSession = null;
          state.controller = null;
          state.exposes = {};
          setVmField(vm, '__puiHostTokens', []);
        },
        initialMount: 'eager',
      }),
  });
  state.controller = state.hostSession.controller as RuntimeController;
  state.invoke = state.hostSession.invokeInCallbackScope;

  const { kernel } = state.hostSession;
  if (kernel && kernel.run) {
    (kernel.run as any).host = { get: () => getRootElement(vm) };
  }
  releaseNativeReadiness.publish();
}

function getLogicalProtoFromState<Props extends PropsBaseType>(
  state: Vue2InternalState<Props>
): Prototype<Props> | null {
  return state.proto;
}

function getInitOptionsFromState<Props extends PropsBaseType>(
  state: Vue2InternalState<Props>
): {
  ownedDecoration?: boolean;
  schedule: (task: () => void) => void;
  getMeta: (key: string) => unknown;
  createVisualSink?: Vue2AdapterOptions<Props>['createVisualSink'];
  residentMotion?: WebResidentMotionOptions;
  shader?: WebShaderHostOptions;
  colorSchemeSource?: ColorSchemeInvalidationSource;
  preferenceSource?: PreferenceInvalidationSource;
  styleSupportSource?: StyleSupportInvalidationSource;
  viewportSource?: ViewportInvalidationSource;
  onLifecycleCheckpoint?: (cp: RuntimeCheckpoint) => void;
  onLifecycleEvent?: (event: RuntimeLifecycleEvent) => void;
  exposeStateWebMode?: ExposeStateWebMode;
  scrollProjection?: ScrollProjectionPreference;
  overlayLayerScheduler?: OverlayLayerScheduler;
} | null {
  return state.initOptions;
}

function notifyPropsChange(vm: any, autoUpdate: boolean) {
  const state = getState(vm);
  if (!state.rawPropsSource) return;
  state.controller?.applyInstanceAssociations(readVue2InstanceAssociations(vm));
  const nextHostProps = state.rawPropsSource.get();
  if (state.lastHostProps && shallowEqualHostProps(state.lastHostProps, nextHostProps)) return;
  state.lastHostProps = nextHostProps;
  for (const cb of state.subs) cb();
  if (autoUpdate) state.controller?.update();
}

function vue2Observable(vm: any) {
  return vm.$options?._base?.observable;
}

function readVue2InstanceAssociations(vm: any): InstanceAssociations {
  return normalizeVue2InstanceAssociations(vm.instanceAssociations, vue2Observable(vm));
}

function trackFocusIngress(vm: any, event: RuntimeLifecycleEvent) {
  if (event.type !== 'mount.phase') return;
  const state = getState(vm);
  state.focusIngressReady = event.phase === 'mounted';
  if (state.focusIngressReady) notifyFocusTargetReady(vm);
}

function stageVue2Decoration(
  vm: any,
  children: any,
  caps: ReturnType<typeof createVue2HostSession>['caps']
) {
  const state = getState(vm);
  const root = getRootElement(vm);
  const generation = state.viewGeneration;
  const previousCommitVersion = vm.__puiCommitVersion;
  const session = state.owner.session;
  const targets = collectWebOwnedDecorationTargets(children);
  const feedback = caps.getFacades().feedback as FeedbackFacade;
  const port = caps.getPort<FeedbackPort>('feedback');
  const lease = targets.length ? port?.captureDecorationLease?.() : undefined;
  const previous = state.decorationView;
  let next = previous?.committed ? previous : undefined;
  let stage: WebOwnedDecorationStage | undefined;
  if (next) {
    feedback.style.validateDecorationTemplate(targets);
    if (!equalOwnedTemplateBlueprint(next.blueprint, children))
      throw new Error('[owned-decoration] structural rebind unsupported');
    if (
      !root ||
      next.root !== root ||
      next.document !== root.ownerDocument ||
      next.generation !== generation ||
      next.session !== session ||
      next.caps !== caps ||
      next.port !== port ||
      next.lease !== lease ||
      !state.owner.hasView ||
      state.viewDisposed ||
      state.terminalDisposed
    )
      throw new Error('[Vue2 Adapter] stale decoration reuse');
    next.stage.assertReusable(root);
    stage = next.stage;
  } else {
    stage = targets.length
      ? createWebOwnedDecorationStage(
          targets,
          (ids) => feedback.style.validateDecorationTemplate(ids),
          { portal: !!caps.getPort<OverlayPort>('overlay')?.getConfig().portal }
        )
      : undefined;
    if (!targets.length) feedback.style.validateDecorationTemplate([]);
    if (stage) {
      if (!port || !lease) throw new Error('[Vue2 Adapter] owned-decoration unavailable');
      next = {
        stage,
        blueprint: children,
        generation,
        root,
        document: root?.ownerDocument ?? null,
        caps,
        session,
        port,
        lease,
        committed: false,
      };
    }
  }
  validateRootSurfaceTemplate(
    state.initOptions.rootSurface,
    children,
    state.initOptions.nativeControl
  );
  renderTemplateToVue2({ h: () => null }, children, {
    authoredChild: state.initOptions.authoredChild,
    decoration: stage,
    nativeControl: state.initOptions.nativeControl,
  });
  if (
    stage &&
    (getRootElement(vm) !== root ||
      state.viewGeneration !== generation ||
      vm.__puiCommitVersion !== previousCommitVersion ||
      state.decorationView !== previous ||
      state.owner.session !== session ||
      port?.captureDecorationLease?.() !== lease)
  )
    throw new Error('[Vue2 Adapter] stale decoration commit');
  if (previous !== next) previous?.stage.retire();
  state.renderDecoration = stage;
  state.decorationView = next;
}

function finishPendingCommit(vm: any, commitVersion: number) {
  const state = getState(vm);
  const root = getRootElement(vm);
  const gate = state.eventGate;
  const isCurrentView = () =>
    commitVersion === vm.__puiCommitVersion &&
    root !== null &&
    getRootElement(vm) === root &&
    state.boundRoot === root &&
    state.eventGate === gate &&
    !state.terminalDisposed &&
    !state.viewDisposed &&
    state.hostActive &&
    vm.__puiShouldExist &&
    state.owner.hasView;
  if (!state.pendingCommit || !isCurrentView()) return;
  const decoration = state.decorationView;
  if (decoration) {
    const session = state.owner.session;
    const port = session?.caps.getPort<FeedbackPort>('feedback');
    if (
      decoration.root !== root ||
      decoration.document !== root!.ownerDocument ||
      decoration.generation !== state.viewGeneration ||
      decoration.caps !== session?.caps ||
      (decoration.committed && decoration.session !== session) ||
      decoration.port !== port ||
      !port?.bindDecorations ||
      port.captureDecorationLease?.() !== decoration.lease
    )
      throw new Error('[Vue2 Adapter] stale decoration commit');
    if (decoration.committed) decoration.stage.assertReusable(root!);
    else
      decoration.stage.bind(root!, (bindings) => port.bindDecorations!(bindings, decoration.lease));
    if (
      !isCurrentView() ||
      state.decorationView !== decoration ||
      root!.ownerDocument !== decoration.document ||
      decoration.generation !== state.viewGeneration ||
      state.owner.session !== session ||
      port.captureDecorationLease?.() !== decoration.lease
    )
      return;
    decoration.session = session;
    decoration.committed = true;
  }
  state.pendingCommit = false;
  const signal = state.pendingSignal;
  state.pendingSignal = null;
  const wasReady = state.viewReady;
  state.viewReady = true;
  state.eventGate?.enable();
  signal?.done?.();
  // Ready is intentionally non-reactive. A visual sink can consume the final
  // style frame without another Vue render, so finish this owned DOM attribute
  // explicitly. A lifecycle callback may replace, hide, or recommit the view.
  if (!isCurrentView() || state.pendingCommit || !state.viewReady) return;
  const revealedRoot = root!;
  // The first published frame must land at the final token value: an authored
  // transition would otherwise sample between the unpublished and final style.
  // finishPendingCommit applies the same reveal barrier as the other hosts, and
  // a presence-bound view carries the descendant suppression rule that an
  // unbound one does not.
  if (!wasReady) {
    const presenceBound = state.owner.session?.caps
      .getPort<OverlayPort>('overlay')
      ?.hasPresenceBinding();
    revealedRoot.setAttribute(PUI_VIEW_REVEALING_ATTR, presenceBound ? 'presence' : '');
  }
  revealedRoot.removeAttribute(PUI_VIEW_PENDING_ATTR);
  if (!wasReady)
    scheduleAfterWebLayout(
      revealedRoot,
      () => {
        if (
          commitVersion !== vm.__puiCommitVersion ||
          getRootElement(vm) !== revealedRoot ||
          revealedRoot.hasAttribute(PUI_VIEW_PENDING_ATTR)
        )
          return;
        revealedRoot.removeAttribute(PUI_VIEW_REVEALING_ATTR);
      },
      state.revealSchedule
    );
  // Remount event listeners and Runtime callback scope are live only after
  // acknowledgement. onUpdated retains Vue2's existing enabled-gate timing.
  notifyFocusTargetReady(vm);
  notifyPortalSubtreeReadiness(root!, isCurrentView);
}

function notifyFocusTargetReady(vm: any) {
  const state = getState(vm);
  const target = getRootElement(vm);
  if (!state.viewReady || !target?.isConnected) return;
  let failed = false;
  let firstError: unknown;
  for (const listener of Array.from(state.focusTargetReadyListeners)) {
    try {
      listener();
    } catch (error) {
      if (!failed) {
        failed = true;
        firstError = error;
      }
    }
  }
  if (failed) throw firstError;
}

function setViewReady(vm: any, value: boolean) {
  const state = getState(vm);
  state.viewReady = value;
  setVmField(vm, '__puiViewReady', value);
  forceUpdate(vm);
}

function setVmField(vm: any, key: string, value: unknown) {
  vm[key] = value;
}

function forceUpdate(vm: any) {
  if (typeof vm.$forceUpdate === 'function') vm.$forceUpdate();
}

function afterVueCommit(runtime: Vue2Runtime, vm: any, cb: () => void) {
  const nextTick = typeof vm.$nextTick === 'function' ? vm.$nextTick.bind(vm) : runtime.nextTick;
  nextTick(cb);
}

function getRootElement(vm: any): HTMLElement | null {
  const ref = vm.$refs?.__puiRoot;
  const el = Array.isArray(ref) ? ref[0] : ref;
  if (isHTMLElement(el)) return el;
  if (isHTMLElement(vm.$el) && vm.$el.getAttribute('data-pui-root') !== null) {
    return vm.$el;
  }
  return null;
}

function isHTMLElement(value: unknown): value is HTMLElement {
  return (
    !!value &&
    typeof value === 'object' &&
    (value as Node).nodeType === 1 &&
    (value as Element).namespaceURI === 'http://www.w3.org/1999/xhtml'
  );
}

function normalizeSlotNodes(slot: unknown) {
  if (Array.isArray(slot)) return slot;
  return slot ?? null;
}

function normalizeVue2Children(children: unknown) {
  if (children == null) return [];
  return Array.isArray(children) ? children : [children];
}

function emitVue2(vm: any, key: string, payload?: unknown, options?: Record<string, unknown>) {
  const propListener = vm.$attrs?.[`on${key.slice(0, 1).toUpperCase()}${key.slice(1)}`];
  if (typeof propListener === 'function') propListener(payload, options);
  if (typeof vm.$emit === 'function') vm.$emit(key, payload, options);
}

function getVNodeData(vm: any) {
  return vm.$vnode?.data ?? {};
}

function getVNodeStaticClass(vm: any) {
  return getVNodeData(vm).staticClass;
}

function getVNodeClass(vm: any) {
  return getVNodeData(vm).class;
}

function getVNodeStaticStyle(vm: any) {
  return getVNodeData(vm).staticStyle;
}

function getVNodeStyle(vm: any) {
  return getVNodeData(vm).style;
}

function mergeHostClass(input: unknown) {
  const values = (Array.isArray(input) ? input : [input])
    .map((value: any) => value ?? '')
    .filter((value: any) => {
      if (Array.isArray(value)) return value.length > 0;
      if (typeof value === 'object') return Object.keys(value).length > 0;
      return String(value).trim().length > 0;
    });

  const out: any[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    if (typeof value !== 'string') {
      out.push(value);
      continue;
    }

    const tokens = value
      .split(/\s+/)
      .map((token) => token.trim())
      .filter(Boolean);

    const unique = tokens.filter((token) => {
      if (seen.has(token)) return false;
      seen.add(token);
      return true;
    });

    if (unique.length > 0) out.push(unique.join(' '));
  }

  return out;
}

function normalizeVue2StyleProp(name: string, fromCssString: boolean): string {
  if (name.startsWith('--')) return name;
  if (!fromCssString && !name.includes('-')) return name;
  return name
    .toLowerCase()
    .replace(/^-ms-/, 'ms-')
    .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function mergeHostStyle(input: unknown): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  const collect = (value: unknown) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }
    if (typeof value === 'string') {
      for (const decl of value.split(/;(?![^(]*\))/)) {
        const idx = decl.indexOf(':');
        if (idx <= 0) continue;
        const raw = decl.slice(0, idx).trim();
        const val = decl.slice(idx + 1).trim();
        if (raw && val) out[normalizeVue2StyleProp(raw, true)] = val;
      }
      return;
    }
    if (typeof value === 'object') {
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        out[normalizeVue2StyleProp(key, false)] = val;
      }
    }
  };
  collect(input);
  return Object.keys(out).length > 0 ? out : undefined;
}

function serializeStyleTokens(tokens: string[]) {
  return tokens.length > 0 ? tokens.join(' ') : undefined;
}

function isFrameworkEventProp(key: string, value: unknown) {
  return /^on[A-Z]/.test(key) && typeof value === 'function';
}
