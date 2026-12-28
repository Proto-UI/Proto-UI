import {
  resolveAdapterAuthoringPrototype,
  resolveRuntimeRootSurface,
  validateRootSurfaceTemplate,
  type AdapterAuthoringOptions,
  type WebShaderHostOptions,
} from '@proto.ui/adapter-base';
import {
  notifyPortalSubtreeReadiness,
  registerPortalViewReadiness,
  createDefaultWebMetaGetter as createDefaultMetaGetter,
  createWebTokenEffectsPort as createVueEffectsPort,
  createWebHostSession as createVueHostSession,
} from '@proto.ui/adapter-base';
import {
  collectWebOwnedDecorationTargets,
  createWebOwnedDecorationStage,
  type WebOwnedDecorationStage,
} from '@proto.ui/adapter-base';
import type { EventPort } from '@proto.ui/module-event';
import type { FeedbackFacade, FeedbackPort } from '@proto.ui/module-feedback';
import {
  getWebPortalDestinationGeneration,
  resolveWebPortalDestinationBinding,
  subscribeWebPortalDestinations,
  notifyWebPortalProjection,
  beginWebPortalMaterialEpoch,
} from '@proto.ui/adapter-base';
import type { WebResidentMotionOptions } from '@proto.ui/adapter-base';
import {
  NATIVE_LINK_DECLARATION,
  resolveWebNativeLinkLocalName,
} from '@proto.ui/module-native-link';
import type { EffectsPort } from '@proto.ui/core';
import { createDeferredViewVisualSink, type VisualFeedbackSink } from '@proto.ui/module-feedback';
import { withoutInstanceAssociations } from '@proto.ui/adapter-base/internal/instance-associations';
import type { InstanceAssociations } from '@proto.ui/core';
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
import { IMAGE_VIEW_DECLARATION, resolveWebImageLocalName } from '@proto.ui/module-image-view';
import {
  createZIndexOverlayLayerScheduler,
  type OverlayLayerScheduler,
  type OverlayPort,
  type OverlayZIndexLayerSchedulerOptions,
} from '@proto.ui/module-overlay';
import type { RawPropsSource } from '@proto.ui/module-props';
import { PropsBaseType } from '@proto.ui/types';

import type { ProtoVueComponent, VueAdapterHandle } from './types';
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
import { createVueModules, createVueOwnerModules, type FocusIntentState } from './runtime/modules';
import { renderTemplateToVue, type VueRuntime as VueRenderRuntime } from './template';

export { __VUE_PROTO_INSTANCE } from './platform/instance-tree';

export type VueRuntime = VueRenderRuntime & {
  defineComponent: (opt: any) => any;
  h: (type: any, props?: any, children?: any) => any;
  Teleport?: any;
  Fragment?: any;
  ref: <T>(v: T) => { value: T };
  shallowRef: <T>(v: T) => { value: T };
  watch: (source: any, cb: (...args: any[]) => void | Promise<void>, options?: any) => unknown;
  onMounted: (cb: () => void) => void;
  onUpdated?: (cb: () => void) => void;
  onBeforeUnmount: (cb: () => void) => void;
  onActivated?: (cb: () => void) => void;
  onDeactivated?: (cb: () => void) => void;
  nextTick: (fn?: () => void) => Promise<void>;
  provide?: (key: symbol, value: unknown) => void;
  inject?: <T>(key: symbol, defaultValue: T) => T;
};

export type { VueAdapterHandle } from './types';

export type VueAdapterProps<Props extends PropsBaseType> = Props &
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

export interface VueAdapterOptions<Props extends PropsBaseType> {
  /** Draft V2 host provider; one fresh sink per physical view. No provider means ordinary style. */
  createVisualSink?: (host: HTMLElement, effects: EffectsPort) => VisualFeedbackSink | null;
  /** Bind raw 0.4 prototypes and their children. Explicit bindAuthoring hosts take precedence. */
  authoring?: AdapterAuthoringOptions;
  residentMotion?: WebResidentMotionOptions;
  shader?: WebShaderHostOptions;
  schedule?: (task: () => void) => void;
  getProps?: (props: VueAdapterProps<Props>) => Partial<Props> | null | undefined;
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

function defaultGetProps<Props extends PropsBaseType>(
  props: VueAdapterProps<Props>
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
    filtered[key] = value;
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

export function createVueAdapter(runtime: VueRuntime) {
  const sharedOverlayLayerScheduler = createZIndexOverlayLayerScheduler();
  const logicalOwnerKey = Symbol('@proto.ui/adapter-vue/logical-owner');

  function AdaptToVue<TProto extends Prototype<any, any>>(
    proto: TProto,
    opt: VueAdapterOptions<ProtoAdapterProps<TProto>> = {}
  ): ProtoVueComponent<TProto> {
    const { getProps: _getProps, rootTag: _rootTag, ...childOptions } = opt;
    const overlayLayerScheduler = resolveOverlayLayerScheduler(
      opt.overlayLayer,
      createZIndexOverlayLayerScheduler,
      sharedOverlayLayerScheduler
    );
    let childrenByPrototype: WeakMap<Prototype, ProtoVueComponent<Prototype>> | undefined;
    function authoredChild(declaration: Prototype): ProtoVueComponent<Prototype> {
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
    opt: VueAdapterOptions<ProtoAdapterProps<TProto>>,
    overlayLayerScheduler: OverlayLayerScheduler,
    authoredChild: (declaration: Prototype) => ProtoVueComponent<Prototype>
  ): ProtoVueComponent<TProto> {
    const runtimeProto = resolveAdapterAuthoringPrototype(proto, 'vue3', opt.authoring);
    type Props = ProtoAdapterProps<TProto>;
    const createVisualSink = opt.createVisualSink;
    const schedule = opt.schedule ?? ((task) => queueMicrotask(task));
    const getProps = opt.getProps ?? defaultGetProps;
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
        '[Vue Adapter] text-control, image-view, file-picker and native-link declarations cannot share a root.'
      );
    }
    const declaredRootTag =
      textControlRootTag ?? imageViewRootTag ?? filePickerRootTag ?? nativeLinkRootTag;
    if (declaredRootTag && opt.rootTag && opt.rootTag !== declaredRootTag) {
      const declarationName = textControlRootTag
        ? 'text-control'
        : imageViewRootTag
          ? 'image-view'
          : filePickerRootTag
            ? 'file-picker'
            : 'native-link';
      throw new Error(
        `[Vue Adapter] ${declarationName} declaration conflicts with rootTag: ${opt.rootTag}`
      );
    }
    const hasNativeControl = Boolean(textControlRootTag || imageViewRootTag || filePickerRootTag);
    const rootSurface = resolveRuntimeRootSurface(runtimeProto, 'vue3', {
      rootTag: opt.rootTag,
      nativeTag: declaredRootTag,
    });
    if (!rootSurface)
      throw new TypeError(
        '[RootSurface] vue3: standalone Prototype requires explicit rootSurface.'
      );
    const rootTag = rootSurface.tag;
    if (opt.rootTag !== undefined && opt.rootTag !== rootTag)
      throw new TypeError(
        `[RootSurface] vue3: rootTag conflicts with ${rootSurface.contract.resolution.kind}(${rootTag}).`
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

    const Component = runtime.defineComponent({
      name: `Proto(${proto.name})`,
      inheritAttrs: false,
      props: {
        instanceAssociations: { type: Object, default: undefined },
        hostClass: { type: [String, Array, Object], default: undefined },
        surfaceClass: { type: [String, Array, Object], default: undefined },
        hostStyle: { type: [String, Array, Object], default: undefined },
        surfaceStyle: { type: [String, Array, Object], default: undefined },
      },
      setup(props: any, ctx: any) {
        const rootRef = runtime.ref<HTMLElement | null>(null);
        const portalOriginRef = runtime.ref<HTMLElement | null>(null);
        const portalDestination = runtime.shallowRef<HTMLElement | null>(null);
        let hostActive = true;
        let hostDisposed = false;
        let activationVersion = 0;
        let portalEpoch: {
          host: HTMLElement;
          destination: HTMLElement;
          registration: object | null;
          material: ReturnType<typeof beginWebPortalMaterialEpoch>;
        } | null = null;
        let lastPortalProjection: { host: HTMLElement; parent: Node | null } | null = null;
        const refreshPortalDestination = () => {
          const host = rootRef.value;
          if (!runtime.Teleport || !host || !shouldExist.value || !hostActive || hostDisposed) {
            const previous = portalEpoch;
            portalEpoch = null;
            portalDestination.value = null;
            lastPortalProjection = null;
            previous?.material.release();
            return;
          }
          if (owner.session?.caps.getPort<OverlayPort>('overlay')?.getConfig().portal !== true)
            return;
          const registryRevision = getWebPortalDestinationGeneration();
          const { destination: next, registration } = resolveWebPortalDestinationBinding(
            portalOriginRef.value ?? host,
            host
          );
          if (registryRevision !== getWebPortalDestinationGeneration() || rootRef.value !== host)
            return;
          if (portalEpoch?.host === host) {
            if (portalEpoch.destination !== next || portalEpoch.registration !== registration)
              portalEpoch.material.suspend();
          } else {
            const previous = portalEpoch;
            portalEpoch = null;
            previous?.material.release();
            if (
              rootRef.value !== host ||
              !shouldExist.value ||
              portalEpoch !== null ||
              registryRevision !== getWebPortalDestinationGeneration()
            )
              return;
            const material = beginWebPortalMaterialEpoch(host);
            if (
              rootRef.value !== host ||
              !shouldExist.value ||
              portalEpoch !== null ||
              registryRevision !== getWebPortalDestinationGeneration()
            ) {
              material.release();
              return;
            }
            portalEpoch = { host, destination: next, registration, material };
            if (portalDestination.value !== next) portalDestination.value = next;
          }
          const committedEpoch = portalEpoch;
          if (!committedEpoch || host.parentNode !== committedEpoch.destination) return;
          const isCommittedPortal = () =>
            rootRef.value === host &&
            portalEpoch === committedEpoch &&
            host.parentNode === committedEpoch.destination;
          committedEpoch.material.commitProjection();
          if (!isCommittedPortal()) return;
          if (
            lastPortalProjection?.host !== host ||
            lastPortalProjection.parent !== host.parentNode
          ) {
            lastPortalProjection = { host, parent: host.parentNode };
            notifyPortalSubtreeReadiness(host, isCommittedPortal);
            if (isCommittedPortal()) notifyWebPortalProjection(host);
          }
        };
        let offPortalDestination: (() => void) | null = null;
        const renderChildren = runtime.shallowRef<any>(null);
        const commitVersion = runtime.ref(0);
        const hostTokens = runtime.shallowRef<string[]>([]);
        const controllerRef = runtime.ref<RuntimeController | null>(null);
        // The gate is an opaque resource: deep ref proxies break view-epoch identity checks.
        const eventGateRef = runtime.shallowRef<ReturnType<typeof createEventGate> | null>(null);
        let revealedGate: ReturnType<typeof createEventGate> | null = null;
        const exposesRef = runtime.ref<Record<string, unknown>>({});
        const invokeRef = runtime.ref<((fn: () => void) => void) | null>(null);
        const scopedExposesReader = createScopedExposesReader(() => invokeRef.value);
        const instanceToken = createLogicalInstance(proto as Prototype<any>);
        const supportsOwnerContext = !!runtime.provide && !!runtime.inject;
        const parentToken = supportsOwnerContext
          ? runtime.inject!(
              logicalOwnerKey,
              null as ReturnType<typeof createLogicalInstance> | null
            )
          : null;
        if (supportsOwnerContext) {
          bindLogicalParent(instanceToken, parentToken, { authority: 'owner' });
          runtime.provide!(logicalOwnerKey, instanceToken);
        }
        const shouldExist = runtime.ref(!supportsOwnerContext);
        let viewReady = false;
        const focusTargetReadyListeners = new Set<() => void>();
        let focusTargetRetryScheduled = false;
        let focusTargetRetryCount = 0;
        const focusIntentState: FocusIntentState = {};
        const portalIsCommitted = () => {
          if (
            owner.session?.caps.getPort<OverlayPort>('overlay')?.getConfig().portal !== true ||
            !runtime.Teleport
          )
            return true;
          return (
            !!portalEpoch &&
            portalEpoch.host === rootRef.value &&
            portalEpoch.host.parentNode === portalEpoch.destination
          );
        };
        const runAll = (fns: Iterable<() => void>) => {
          let failed = false;
          let firstError: unknown;
          for (const fn of fns) {
            try {
              fn();
            } catch (error) {
              if (!failed) {
                failed = true;
                firstError = error;
              }
            }
          }
          if (failed) throw firstError;
        };
        const notifyFocusTargetReady = () => {
          const target = rootRef.value;
          if (!portalIsCommitted() || !viewReady || !target?.isConnected) return;
          runAll(Array.from(focusTargetReadyListeners));
        };

        const subs = new Set<() => void>();
        const rawPropsSource: RawPropsSource<Props> = {
          debugName: `${proto.name}#raw-props`,
          emptyStringIsTrue: true,
          get() {
            const nextProps = getProps({
              ...(ctx.attrs ?? {}),
              ...(props ?? {}),
            } as VueAdapterProps<Props>);
            return withoutInstanceAssociations(nextProps) as Readonly<Props & PropsBaseType>;
          },
          subscribe(cb) {
            subs.add(cb);
            return () => subs.delete(cb);
          },
        };

        let pendingCommit = false;
        let renderDecoration: WebOwnedDecorationStage | undefined;
        let viewGeneration = 0;
        let decorationView: {
          stage: WebOwnedDecorationStage;
          blueprint: TemplateChildren;
          generation: number;
          root: HTMLElement | null;
          document: Document | null;
          caps: ReturnType<typeof createVueHostSession<Props>>['caps'];
          session: ReturnType<typeof createVueHostSession<Props>> | null;
          port: FeedbackPort;
          lease: object;
          committed: boolean;
        } | null = null;
        let commitGeneration = 0;
        let pendingSignal: CommitSignal | null = null;
        let hostSession: ReturnType<typeof createVueHostSession<Props>> | null = null;
        const owner = createViewEpochOwner<Props>({ prototypeName: proto.name });
        let boundRoot: HTMLElement | null = null;

        const createHostSession = (
          wiring: Parameters<typeof createVueHostSession<Props>>[0]['wiring'],
          initialMount: 'eager' | 'manual'
        ) =>
          createVueHostSession({
            proto: runtimeProto,
            schedule,
            rawPropsSource,
            getInstanceAssociations: () => props.instanceAssociations ?? {},
            viewOperations: { capture: () => owner.captureViewOperation() },
            wiring,
            eventGate: {
              disable: () => eventGateRef.value?.disable(),
              dispose: () => owner.disposeView(),
            },
            router: {
              dispose: () => owner.disposeView(),
            },
            onLifecycleCheckpoint: opt.diagnostics?.onLifecycleCheckpoint,
            onLifecycleEvent: opt.diagnostics?.onLifecycleEvent,
            onCommit: (children, signal, caps) => {
              const root = rootRef.value;
              const generation = viewGeneration;
              const previousCommitGeneration = commitGeneration;
              const session = owner.session;
              const targets = collectWebOwnedDecorationTargets(children);
              const feedback = caps.getFacades().feedback as FeedbackFacade;
              const port = caps.getPort<FeedbackPort>('feedback');
              const lease = targets.length ? port?.captureDecorationLease?.() : undefined;
              const previous = decorationView;
              let next = previous?.committed ? previous : null;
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
                  !owner.hasView
                )
                  throw new Error('[Vue Adapter] stale decoration reuse');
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
                  if (!port || !lease)
                    throw new Error('[Vue Adapter] owned-decoration unavailable');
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
              validateRootSurfaceTemplate(rootSurface, children, hasNativeControl);
              renderTemplateToVue({ h: () => null }, children, {
                authoredChild,
                decoration: stage,
                nativeControl: hasNativeControl,
              });
              if (
                stage &&
                (rootRef.value !== root ||
                  viewGeneration !== generation ||
                  commitGeneration !== previousCommitGeneration ||
                  decorationView !== previous ||
                  owner.session !== session ||
                  port?.captureDecorationLease?.() !== lease)
              )
                throw new Error('[Vue Adapter] stale decoration commit');
              if (previous !== next) previous?.stage.retire();
              renderDecoration = stage;
              decorationView = next;
              commitGeneration += 1;
              pendingCommit = true;
              pendingSignal = signal;
              renderChildren.value = children;
              commitVersion.value += 1;
            },
            onAfterUnmount: () => {
              scopedExposesReader.invalidate();
              invokeRef.value = null;
              hostSession = null;
              controllerRef.value = null;
              exposesRef.value = {};
              hostTokens.value = [];
            },
            initialMount,
          });

        const ownerModuleArgs = {
          ownedDecoration,
          instanceToken,
          emit: (key: string, payload?: unknown, options?: Record<string, unknown>) => {
            ctx.emit(key, payload, options);
          },
          rawPropsSource,
          getMeta,
          colorSchemeSource,
          preferenceSource,
          styleSupportSource,
          viewportSource,
          setExposes: (record: Record<string, unknown>) => {
            exposesRef.value = record;
          },
          runInCallbackScope: (fn: () => void) => {
            const invoke = invokeRef.value;
            if (invoke) invoke(fn);
            else fn();
          },
          overlayLayerScheduler,
        };
        if (supportsOwnerContext) {
          const ownerModules = createVueOwnerModules(ownerModuleArgs);
          hostSession = owner.initialize({
            modules: ownerModules,
            createSession: (wiring) => createHostSession(wiring, 'manual'),
            onViewIntent: (snapshot) => {
              shouldExist.value = snapshot.present;
            },
          }) as ReturnType<typeof createVueHostSession<Props>>;
          controllerRef.value = hostSession.controller as RuntimeController;
          invokeRef.value = hostSession.invokeInCallbackScope;
          const initialIntent = hostSession.viewIntent.getSnapshot();
          shouldExist.value = initialIntent.present;
        }

        ctx.expose({
          update: () => controllerRef.value?.update(),
          getExposes: () =>
            scopedExposesReader.read(exposesRef.value ?? {}) as ProtoAdapterExposes<TProto>,
          invokeInCallbackScope: (fn: () => void) => invokeRef.value?.(fn),
        } satisfies VueAdapterHandle<TProto>);

        let lastHostProps = rawPropsSource.get();
        const notifyPropsChange = () => {
          controllerRef.value?.applyInstanceAssociations(props.instanceAssociations ?? {});
          const nextHostProps = rawPropsSource.get();
          if (shallowEqualHostProps(lastHostProps, nextHostProps)) return;
          lastHostProps = nextHostProps;
          for (const cb of subs) cb();
          if (autoUpdate) controllerRef.value?.update();
        };

        runtime.watch(props as any, notifyPropsChange, { deep: true });
        runtime.watch(() => ctx.attrs, notifyPropsChange, { deep: true });
        // Vue's attrs object always exposes the latest values but is not a
        // reactive watch source. Protocol props live in attrs because the
        // adapter component cannot declare instance-time prototype props.
        // Reconcile once the host component has received a parent update.
        runtime.onUpdated?.(notifyPropsChange);

        const notifyCommittedPortalSubtree = (readyTarget: HTMLElement | null) => {
          if (!readyTarget || !readyTarget.isConnected) return;
          const committedEpoch = portalEpoch;
          if (
            committedEpoch &&
            committedEpoch.host === readyTarget &&
            readyTarget.parentNode === committedEpoch.destination
          ) {
            notifyPortalSubtreeReadiness(
              readyTarget,
              () =>
                rootRef.value === readyTarget &&
                portalEpoch === committedEpoch &&
                readyTarget.parentNode === committedEpoch.destination
            );
          } else if (
            owner.session?.caps.getPort<OverlayPort>('overlay')?.hasPresenceBinding() === true &&
            !readyTarget.hasAttribute(PUI_VIEW_DETACHED_ATTR)
          ) {
            notifyPortalSubtreeReadiness(
              readyTarget,
              () =>
                rootRef.value === readyTarget &&
                readyTarget.isConnected &&
                !readyTarget.hasAttribute(PUI_VIEW_DETACHED_ATTR)
            );
          }
        };

        runtime.watch(
          () => commitVersion.value,
          async () => {
            if (!pendingCommit) return;
            pendingCommit = false;
            const generation = commitGeneration;
            const signal = pendingSignal;
            const gate = eventGateRef.value;
            const decoration = decorationView;
            const capturedRoot = rootRef.value;
            pendingSignal = null;
            await runtime.nextTick();
            if (
              generation !== commitGeneration ||
              gate !== eventGateRef.value ||
              rootRef.value !== capturedRoot ||
              !shouldExist.value
            )
              return;
            if (decoration) {
              const session = owner.session;
              const port = session?.caps.getPort<FeedbackPort>('feedback');
              if (
                decorationView !== decoration ||
                !capturedRoot ||
                decoration.root !== capturedRoot ||
                decoration.document !== capturedRoot.ownerDocument ||
                decoration.generation !== viewGeneration ||
                decoration.caps !== session?.caps ||
                (decoration.committed && decoration.session !== session) ||
                decoration.port !== port ||
                !owner.hasView ||
                !port?.bindDecorations ||
                port.captureDecorationLease?.() !== decoration.lease
              )
                throw new Error('[Vue Adapter] stale decoration commit');
              if (decoration.committed) decoration.stage.assertReusable(capturedRoot);
              else
                decoration.stage.bind(capturedRoot, (bindings) =>
                  port.bindDecorations!(bindings, decoration.lease)
                );
              if (
                generation !== commitGeneration ||
                gate !== eventGateRef.value ||
                rootRef.value !== capturedRoot ||
                capturedRoot.ownerDocument !== decoration.document ||
                decorationView !== decoration ||
                decoration.generation !== viewGeneration ||
                owner.session !== session ||
                !owner.hasView ||
                port.captureDecorationLease?.() !== decoration.lease
              )
                return;
              decoration.session = session;
              decoration.committed = true;
            }
            viewReady = true;
            notifyFocusTargetReady();
            signal?.done?.();
            // A lifecycle callback can synchronously commit again or detach.
            // Only this completed commit may reopen its own observation gate.
            if (
              generation !== commitGeneration ||
              gate !== eventGateRef.value ||
              !shouldExist.value
            )
              return;
            const revealedRoot = rootRef.value;
            const firstReveal = revealedGate !== gate;
            revealedGate = gate;
            // Keep the first authored style from transitioning from the unstyled host.
            if (firstReveal) {
              const presenceBound = owner.session?.caps
                .getPort<OverlayPort>('overlay')
                ?.hasPresenceBinding();
              revealedRoot?.setAttribute(PUI_VIEW_REVEALING_ATTR, presenceBound ? 'presence' : '');
            }
            revealedRoot?.removeAttribute(PUI_VIEW_PENDING_ATTR);
            if (firstReveal && revealedRoot) {
              scheduleAfterWebLayout(
                revealedRoot,
                () => {
                  if (
                    rootRef.value === revealedRoot &&
                    gate === eventGateRef.value &&
                    !revealedRoot.hasAttribute(PUI_VIEW_PENDING_ATTR)
                  ) {
                    revealedRoot.removeAttribute(PUI_VIEW_REVEALING_ATTR);
                  }
                },
                schedule
              );
            }
            gate?.enable();
            // onUpdated can schedule a Vue removal or replacement. Announce
            // observation readiness after that host commit has settled.
            const readyTarget = rootRef.value;
            runtime.nextTick().then(() => {
              if (
                generation === commitGeneration &&
                gate === eventGateRef.value &&
                rootRef.value === readyTarget
              ) {
                notifyFocusTargetReady();
                notifyCommittedPortalSubtree(readyTarget);
              }
            });
          },
          { flush: 'post' }
        );

        runtime.watch(
          hostTokens,
          () => {
            const target = rootRef.value;
            if (!viewReady || !shouldExist.value || !target?.isConnected) return;
            notifyFocusTargetReady();
            notifyCommittedPortalSubtree(target);
          },
          { flush: 'post' }
        );

        let lastInitRoot: HTMLElement | null = null;

        const initSession = () => {
          const rootEl = rootRef.value;
          if (!rootEl || rootEl === lastInitRoot) return;
          lastInitRoot = rootEl;

          try {
            markProtoInstance(rootEl, proto as Prototype<any>, instanceToken);
          } catch (error) {
            // Marker publication can replay a pending request before a view
            // disposer exists. Roll back only this root, retaining the first error.
            try {
              unbindProtoInstance(instanceToken, rootEl);
            } catch {
              /* original error wins */
            }
            if (lastInitRoot === rootEl) lastInitRoot = null;
            throw error;
          }
          boundRoot = rootEl;

          const eventGate = createEventGate();
          eventGateRef.value = eventGate;

          const eventPort = hostSession?.caps.getPort<EventPort>('event');
          const router = createWebProtoEventRouter({
            rootRegistrations: eventPort,
            globalKeyDown: eventPort?.hasGlobalRegistration?.('key.down') !== false,
            globalKeyUp: eventPort?.hasGlobalRegistration?.('key.up') !== false,
            rootEl,
            instanceToken,
            resolveSemanticEventRoute: resolveLogicalTriggerEventRouteForTarget,
            isSemanticEventRouteCandidate: isLogicalEventRouteCandidate,
            globalEl:
              rootEl.ownerDocument?.defaultView ??
              (typeof window === 'undefined' ? rootEl : window),
            isEnabled: () => eventGate.isEnabled?.() ?? true,
          });
          bindLogicalEventTarget(instanceToken, router.rootTarget);
          const physicalGeneration = ++viewGeneration;
          let viewDisposed = false;
          let ownedVisualStyle: string | null = null;
          let focusRetryGeneration = 0;
          let releaseRequestedTargetReady: (() => void) | undefined;
          const clearRequestedTargetReady = () => {
            const release = releaseRequestedTargetReady;
            releaseRequestedTargetReady = undefined;
            release?.();
          };
          const releaseNativeReadiness = registerNativeFocusReadiness(
            instanceToken,
            {
              isReady: () =>
                !viewDisposed &&
                shouldExist.value &&
                viewReady &&
                portalIsCommitted() &&
                eventGate.isEnabled() &&
                rootRef.value === rootEl &&
                rootEl.isConnected &&
                !rootEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`) &&
                !rootEl.closest(`[${PUI_VIEW_PENDING_ATTR}]`) &&
                rootEl.ownerDocument?.defaultView?.getComputedStyle?.(rootEl)?.visibility !==
                  'hidden',
              subscribe: (listener) => {
                focusTargetReadyListeners.add(listener);
                return () => focusTargetReadyListeners.delete(listener);
              },
            },
            { deferPublication: true }
          );
          const releasePortalReadiness = registerPortalViewReadiness(rootEl, () => {
            if (
              !viewDisposed &&
              viewGeneration === physicalGeneration &&
              boundRoot === rootEl &&
              eventGateRef.value === eventGate &&
              rootRef.value === rootEl
            )
              notifyFocusTargetReady();
          });
          const disposeView = () => {
            if (viewDisposed) return;
            viewDisposed = true;
            const retiredGeneration =
              viewGeneration === physicalGeneration ? ++viewGeneration : null;
            if (decorationView?.generation === physicalGeneration) {
              decorationView.stage.retire();
              decorationView = null;
            }
            const releases = [
              releasePortalReadiness,
              () => {
                if (
                  ownedVisualStyle !== null &&
                  rootEl.getAttribute('data-pui-style') === ownedVisualStyle
                )
                  rootEl.removeAttribute('data-pui-style');
              },
              () => eventGate.disable(),
              () => eventGate.dispose(),
              clearRequestedTargetReady,
              () => unbindLogicalEventTarget(instanceToken, router.rootTarget),
              () => router.dispose(),
              () => unbindProtoInstance(instanceToken, rootEl),
              () => {
                if (boundRoot === rootEl) boundRoot = null;
                if (eventGateRef.value === eventGate) {
                  eventGateRef.value = null;
                  focusTargetRetryScheduled = false;
                }
              },
              // Publish invalidation after releasing old bindings. Pending focus
              // callbacks may throw; every old-view release must still complete.
              releaseNativeReadiness,
              () => {
                if (
                  retiredGeneration !== null &&
                  viewGeneration === retiredGeneration &&
                  lastInitRoot === rootEl
                ) {
                  lastInitRoot = null;
                }
              },
            ];
            runAll(releases);
          };

          const effectsPort = createVueEffectsPort((tokens) => {
            if (viewDisposed || rootRef.value !== rootEl) return;
            hostTokens.value = tokens;
            if (viewDisposed || rootRef.value !== rootEl) return;
            // One physical owner commits provider style before optical sampling.
            if (createVisualSink) {
              ownedVisualStyle = serializeStyleTokens(tokens) ?? null;
              if (ownedVisualStyle === null) rootEl.removeAttribute('data-pui-style');
              else if (rootEl.getAttribute('data-pui-style') !== ownedVisualStyle)
                rootEl.setAttribute('data-pui-style', ownedVisualStyle);
            }
          });

          const modules = createVueModules({
            ...ownerModuleArgs,
            ...resolveDocMetaSources(rootEl.ownerDocument),
            getPortalOrigin: () => portalOriginRef.value,
            el: rootEl,
            router,
            effectsPort,
            residentMotion: opt.residentMotion,
            shader: opt.shader,
            visualFeedbackSink: createVisualSink
              ? createDeferredViewVisualSink(
                  () => createVisualSink!(rootEl, effectsPort),
                  (frame) => {
                    effectsPort.queueStyle({ ...frame.style, tokens: [...frame.style.tokens] });
                    effectsPort.requestFlush();
                  }
                )
              : undefined,
            exposeStateWebMode,
            scrollProjection,
            // A child of a detached ancestor still mounts and attaches its own
            // view, so readiness has to consult the subtree, not just this host.
            // Keep committed effects/blur/A11y independent of acquisition.
            // A pending reveal must not withdraw an already committed A11y target.
            isViewReady: () =>
              viewReady &&
              portalIsCommitted() &&
              !viewDisposed &&
              !rootRef.value?.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
            isEntryAcquisitionReady: (target) => {
              clearRequestedTargetReady();
              if (isFocusTargetOwnerReady(target)) return true;
              releaseRequestedTargetReady = subscribeFocusTargetOwnerReady(target, () => {
                if (viewDisposed) return;
                clearRequestedTargetReady();
                notifyFocusTargetReady();
              });
              return false;
            },
            focusIntentState: focusIntentState,
            onFocusIntent: () => {
              focusTargetRetryCount = 0;
              focusRetryGeneration += 1;
              focusTargetRetryScheduled = false;
            },
            onFocusPendingReleased: () => {
              focusRetryGeneration += 1;
              focusTargetRetryScheduled = false;
              clearRequestedTargetReady();
            },
            onFocusAcquired: () => {
              focusTargetRetryCount = 0;
              // Completion retires queued work for this intent in the current view.
              focusRetryGeneration += 1;
              focusTargetRetryScheduled = false;
              clearRequestedTargetReady();
            },
            getCurrentElement: () => rootRef.value,
            subscribeTargetReady: (listener) => {
              focusTargetReadyListeners.add(listener);
              return () => focusTargetReadyListeners.delete(listener);
            },
            retryTargetReady: () => {
              if (focusTargetRetryScheduled || focusTargetRetryCount >= MAX_FOCUS_TARGET_RETRIES) {
                return;
              }
              focusTargetRetryScheduled = true;
              focusTargetRetryCount += 1;
              const generation = focusRetryGeneration;
              scheduleAfterWebLayout(
                rootRef.value,
                () => {
                  if (viewDisposed || generation !== focusRetryGeneration) return;
                  focusTargetRetryScheduled = false;
                  notifyFocusTargetReady();
                },
                schedule
              );
            },
          });

          const initialSession = !owner.session;
          try {
            hostSession = owner.attachView({
              modules,
              disposeView,
              isViewAdmitted: () =>
                !viewDisposed &&
                rootRef.value === rootEl &&
                rootEl.isConnected &&
                !rootEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
              createSession: (wiring) => {
                try {
                  return createHostSession(wiring, 'eager');
                } catch (error) {
                  try {
                    wiring.afterUnmount();
                  } catch {
                    /* preserve construction error */
                  }
                  throw error;
                }
              },
            });

            controllerRef.value = hostSession.controller as RuntimeController;
            invokeRef.value = hostSession.invokeInCallbackScope;

            const { kernel } = hostSession;
            if (kernel && kernel.run) {
              (kernel.run as any).host = { get: () => rootRef.value };
            }
            releaseNativeReadiness.publish();
          } catch (error) {
            if (initialSession) {
              try {
                void owner.dispose().catch(() => {});
              } catch {
                /* preserve author failure */
              }
            }
            throw error;
          }
        };

        runtime.onMounted(() => {
          offPortalDestination = subscribeWebPortalDestinations(refreshPortalDestination);
          refreshPortalDestination();
          const rootEl = rootRef.value;
          if (rootEl) installViewVisibilityRule(rootEl.ownerDocument);
          // A detached host is mounted now, so reaching this hook no longer
          // means the view should attach. Leave that to the presence watcher,
          // or the first real open finds `lastInitRoot` already claimed.
          if (shouldExist.value) initSession();
          runtime.nextTick().then(notifyFocusTargetReady);
        });
        runtime.onUpdated?.(() => {
          refreshPortalDestination();
          const target = rootRef.value;
          if (!viewReady || !target?.isConnected) return;
          notifyFocusTargetReady();
          runtime.nextTick().then(() => {
            if (rootRef.value === target) notifyFocusTargetReady();
          });
        });
        runtime.onDeactivated?.(() => {
          hostActive = false;
          activationVersion += 1;
          viewReady = false;
          rootRef.value?.removeAttribute(PUI_VIEW_REVEALING_ATTR);
          rootRef.value?.setAttribute(PUI_VIEW_PENDING_ATTR, '');
          refreshPortalDestination();
          try {
            if (owner.hasView) return owner.detachView();
          } finally {
            if (!owner.hasView) lastInitRoot = null;
          }
        });
        runtime.onActivated?.(() => {
          hostActive = true;
          const version = ++activationVersion;
          refreshPortalDestination();
          runtime.nextTick().then(() => {
            if (!hostDisposed && hostActive && version === activationVersion && shouldExist.value) {
              initSession();
            }
          });
        });

        runtime.watch(
          () => shouldExist.value,
          async (val: boolean) => {
            if (val) {
              viewReady = false;
              await runtime.nextTick();
              if (shouldExist.value && hostActive && !hostDisposed) initSession();
            } else {
              eventGateRef.value?.disable?.();
              rootRef.value?.removeAttribute(PUI_VIEW_REVEALING_ATTR);
              try {
                if (owner.hasView) return owner.detachView();
              } finally {
                // Release errors must not strand the retained host's init marker.
                // A synchronously attached replacement owns its own bookkeeping.
                if (!owner.hasView) {
                  lastInitRoot = null;
                  if (!shouldExist.value) {
                    hostTokens.value = [];
                    viewReady = false;
                  }
                }
              }
            }
          },
          { flush: 'post' }
        );

        runtime.watch(
          rootRef,
          () => {
            if (!shouldExist.value || !hostActive || hostDisposed) return;
            const currentRoot = rootRef.value;
            if (currentRoot && currentRoot !== lastInitRoot) {
              runtime.nextTick().then(() => {
                if (
                  rootRef.value === currentRoot &&
                  shouldExist.value &&
                  hostActive &&
                  !hostDisposed
                ) {
                  initSession();
                }
              });
            }
          },
          { flush: 'post' }
        );

        runtime.onBeforeUnmount(() => {
          hostDisposed = true;
          activationVersion += 1;
          offPortalDestination?.();
          offPortalDestination = null;
          const previous = portalEpoch;
          portalEpoch = null;
          lastPortalProjection = null;
          previous?.material.release();
          try {
            // Vue observes rejected lifecycle promises through errorHandler.
            return owner.dispose();
          } finally {
            lastInitRoot = null;
          }
        });

        return () => {
          validateRootSurfaceTemplate(rootSurface, renderChildren.value, hasNativeControl);
          const present = shouldExist.value;
          const overlayPort = owner.session?.caps.getPort<OverlayPort>('overlay');
          // Overlay content is detached, not unmounted, when it is not present:
          // the host element and the authored children stay put so collection
          // members keep registering, and the shared detached rule takes them
          // out of paint, a11y, and tab order. Prototypes that drive presence
          // directly through `lifecycle.setPresent`, such as Tabs Content, keep
          // unmounting.
          const retainsChildren = overlayPort?.hasPresenceBinding() === true;
          const detached = !present && retainsChildren;
          if (!present && !detached) return null;

          const slotNodes = ctx.slots.default ? ctx.slots.default() : null;
          // The first presence render precedes initSession's nextTick. Keep
          // retained authored children until that view actually submits its
          // first template; rendering the initial null would destroy Item
          // owners just before entry focus resolves them. A submitted null is
          // still an explicit empty template, so test the commit version.
          const rendered =
            present && (!retainsChildren || commitVersion.value > 0)
              ? renderTemplateToVue(runtime, renderChildren.value, {
                  authoredChild,
                  slot: slotNodes as any,
                  decoration: renderDecoration,
                  nativeControl: hasNativeControl,
                })
              : slotNodes;

          const content = runtime.h(
            rootTag,
            {
              ...(filePickerRootTag ? { type: 'file' } : {}),
              // Native VNode hooks retain post-commit reconciliation when the
              // optional component-updated hook is absent, including renders
              // whose root, origin, presence and destination refs are unchanged.
              ...(runtime.onUpdated
                ? {}
                : {
                    onVnodeMounted: refreshPortalDestination,
                    onVnodeUpdated: refreshPortalDestination,
                    onVnodeUnmounted: refreshPortalDestination,
                  }),
              ref: (el: HTMLElement | null) => {
                rootRef.value = el;
                // Marker-first portals acquire their first root after onMounted.
                if (el) installViewVisibilityRule(el.ownerDocument);
              },
              class: mergeHostClass([props.surfaceClass, props.hostClass, ctx.attrs.class]),
              style: mergeHostStyle([props.surfaceStyle, props.hostStyle, ctx.attrs.style]),
              dir: ctx.attrs.dir ?? props.dir,
              'data-pui-root': '',
              'data-pui-root-layout': rootSurface.display,
              [PUI_VIEW_DETACHED_ATTR]: detached ? '' : undefined,
              [PUI_VIEW_PENDING_ATTR]:
                viewReady && revealedGate !== null && revealedGate === eventGateRef.value
                  ? undefined
                  : '',
              ...(createVisualSink
                ? {}
                : { 'data-pui-style': serializeStyleTokens(hostTokens.value) }),
              'data-demo-ref': ctx.attrs['data-demo-ref'] as string | undefined,
            },
            rendered as any
          );
          // Preserve the same Teleport/VNode owner while an Overlay retains its
          // detached children. Switching a bare root into a Teleport remounts
          // those children and retires an entry-focus request already handed
          // to the selected Item. Disabled Teleport keeps the retained host in
          // the author tree until this view is present again.
          if (overlayPort?.getConfig().portal === true && runtime.Teleport) {
            // A selector target is resolved by Vue's renderer document, which
            // may differ from a same-origin iframe author tree. Commit the
            // origin first when needed, then use its actual Document's body.
            const target =
              portalDestination.value ??
              portalOriginRef.value?.ownerDocument.body ??
              rootRef.value?.ownerDocument.body;
            const portal = target
              ? runtime.h(runtime.Teleport, { to: target, disabled: !present }, [content])
              : null;
            const children = [
              runtime.h('span', {
                ref: (el: HTMLElement | null) => {
                  portalOriginRef.value = el;
                },
                hidden: true,
                'aria-hidden': true,
                'data-pui-portal-origin': '',
              }),
              portal,
            ];
            // Vue normalizes array roots into a Fragment even when the optional
            // Fragment export is not supplied to the Adapter runtime.
            return runtime.Fragment ? runtime.h(runtime.Fragment, null, children) : children;
          }
          return content;
        };
      },
    }) as ProtoVueComponent<TProto>;

    return Component;
  }

  return AdaptToVue;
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

function mergeHostStyle(input: unknown) {
  const values = (Array.isArray(input) ? input : [input])
    .flatMap((value) => {
      if (value == null || value === '') return [];
      return Array.isArray(value) ? value : [value];
    })
    .filter((value) => {
      if (value == null || value === '') return false;
      if (typeof value === 'object') return Object.keys(value as object).length > 0;
      return String(value).trim().length > 0;
    });

  if (values.length === 0) return undefined;
  if (values.length === 1) return values[0];
  return values;
}

function serializeStyleTokens(tokens: string[]) {
  return tokens.length > 0 ? tokens.join(' ') : undefined;
}

function isFrameworkEventProp(key: string, value: unknown) {
  if (!/^on[A-Z]/.test(key)) return false;
  if (typeof value === 'function') return true;
  if (!Array.isArray(value) || value.length === 0) return false;
  for (let i = 0; i < value.length; i += 1) {
    if (typeof value[i] !== 'function') return false;
  }
  return true;
}
