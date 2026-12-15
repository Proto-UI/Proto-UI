import type { WebShaderHostOptions } from '@proto.ui/adapter-base';
import { diagnoseHostProps } from './host-prop-diagnostics';
import {
  notifyPortalSubtreeReadiness,
  registerPortalViewReadiness,
  createDefaultWebMetaGetter as createDefaultMetaGetter,
  createWebTokenEffectsPort as createReactEffectsPort,
  createWebHostSession as createReactHostSession,
} from '@proto.ui/adapter-base';
import type { EventPort } from '@proto.ui/module-event';
import {
  collectWebOwnedDecorationTargets,
  createWebOwnedDecorationStage,
  type WebOwnedDecorationStage,
} from '@proto.ui/adapter-base';
import type { FeedbackFacade, FeedbackPort } from '@proto.ui/module-feedback';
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
  getWebPortalDestinationGeneration,
  resolveWebPortalDestinationBinding,
  subscribeWebPortalDestinations,
  notifyWebPortalProjection,
  beginWebPortalMaterialEpoch,
  createDeferredOwnerDisposal,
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
  type ProtoAdapterProps,
  scheduleAfterWebLayout,
} from '@proto.ui/adapter-base';
import type { ExposeStateWebMode } from '@proto.ui/module-expose-state-web';
import {
  resolveWebTextControlLocalName,
  TEXT_CONTROL_DECLARATION,
} from '@proto.ui/module-text-control';
import { IMAGE_VIEW_DECLARATION, resolveWebImageLocalName } from '@proto.ui/module-image-view';
import {
  createZIndexOverlayLayerScheduler,
  type OverlayPort,
  type OverlayLayerScheduler,
  type OverlayZIndexLayerSchedulerOptions,
} from '@proto.ui/module-overlay';
import type { RawPropsSource } from '@proto.ui/module-props';
import { PropsBaseType } from '@proto.ui/types';

import type { ProtoReactComponent, ReactAdapterHandle } from './types';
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
  createReactModules,
  createReactOwnerModules,
  type FocusIntentState,
} from './runtime/modules';
import { renderTemplateToReact, type ReactRuntime as ReactRenderRuntime } from './template';

export { __REACT_PROTO_INSTANCE } from './platform/instance-tree';

export type ReactRuntime = ReactRenderRuntime & {
  useState: <T>(init: T) => [T, (next: T) => void];
  useRef: <T>(init: T) => { current: T };
  useEffect: (cb: () => void | (() => void), deps?: any[]) => void;
  useLayoutEffect: (cb: () => void | (() => void), deps?: any[]) => void;
  useImperativeHandle: (ref: any, create: () => any, deps?: any[]) => void;
  forwardRef: (render: (props: any, ref: any) => any) => any;
  createElement: (type: any, props?: any, ...children: any[]) => any;
  Fragment?: any;
  createPortal?: (children: any, container: Element, key?: string) => any;
  createContext?: <T>(defaultValue: T) => { Provider: any };
  // Context is an opaque runtime handle to the adapter. Keeping the input
  // structural would incorrectly require React.useContext to accept a partial
  // Context object, which the real React type correctly rejects.
  useContext?: <T>(context: any) => T;
};

export type { ReactAdapterHandle } from './types';

export type ReactAdapterProps<Props extends PropsBaseType> = Props &
  PropsBaseType & {
    /** Explicit semantic associations, including accessible Label pairing; never generic DOM attribute forwarding. */
    instanceAssociations?: InstanceAssociations;
    dir?: 'ltr' | 'rtl' | 'auto';
    children?: any;
    className?: string;
    hostClassName?: string;
    surfaceClassName?: string;
    style?: any;
    hostStyle?: any;
    surfaceStyle?: any;
    [key: `on${string}`]: unknown;
  };

export interface ReactAdapterOptions<Props extends PropsBaseType> {
  /** Draft V2 host provider; one fresh sink per physical view. No provider means ordinary style. */
  createVisualSink?: (host: HTMLElement, effects: EffectsPort) => VisualFeedbackSink | null;
  residentMotion?: WebResidentMotionOptions;
  shader?: WebShaderHostOptions;
  schedule?: (task: () => void) => void;
  getProps?: (props: ReactAdapterProps<Props>) => Partial<Props> | null | undefined;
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

type ReactRuntimeInput = ReactRuntime | { React: ReactRuntime };

function defaultGetProps<Props extends PropsBaseType>(
  props: ReactAdapterProps<Props>
): Partial<Props> {
  const {
    children,
    className,
    hostClassName,
    surfaceClassName,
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

function snapshotRawProps<Props extends PropsBaseType>(
  value: Partial<Props> | null | undefined
): Record<string, unknown> {
  return { ...(value ?? {}) };
}

function hasSameRawProps(
  previous: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>
): boolean {
  const previousKeys = Object.keys(previous);
  const nextKeys = Object.keys(next);
  if (previousKeys.length !== nextKeys.length) return false;
  return previousKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(next, key) && Object.is(previous[key], next[key])
  );
}

const MAX_FOCUS_TARGET_RETRIES = 3;
export function createReactAdapter(runtimeInput: ReactRuntimeInput) {
  const runtime = normalizeRuntime(runtimeInput);
  const sharedOverlayLayerScheduler = createZIndexOverlayLayerScheduler();
  const logicalOwnerContext = runtime.createContext?.<ReturnType<
    typeof createLogicalInstance
  > | null>(null);

  function AdaptToReact<TProto extends Prototype<any, any>>(
    proto: TProto,
    opt: ReactAdapterOptions<ProtoAdapterProps<TProto>> = {}
  ): ProtoReactComponent<TProto> {
    const { getProps: _getProps, rootTag: _rootTag, ...childOptions } = opt;
    const overlayLayerScheduler = resolveOverlayLayerScheduler(
      opt.overlayLayer,
      createZIndexOverlayLayerScheduler,
      sharedOverlayLayerScheduler
    );
    // A component type closes over this adaptation's host services. Reuse it
    // at every depth so React owns keyed relocation and disposal.
    let childrenByPrototype: WeakMap<Prototype, ProtoReactComponent<Prototype>> | undefined;
    function authoredChild(declaration: Prototype): ProtoReactComponent<Prototype> {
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
    opt: ReactAdapterOptions<ProtoAdapterProps<TProto>>,
    overlayLayerScheduler: OverlayLayerScheduler,
    authoredChild: (declaration: Prototype) => ProtoReactComponent<Prototype>
  ): ProtoReactComponent<TProto> {
    type Props = ProtoAdapterProps<TProto>;
    const createVisualSink = opt.createVisualSink;
    const schedule = opt.schedule ?? ((task) => queueMicrotask(task));
    const getProps = opt.getProps ?? defaultGetProps;
    const getMeta = opt.getMeta ?? createDefaultMetaGetter();
    const colorSchemeSource = opt.getMeta ? undefined : createDefaultWebColorSchemeSource(getMeta);
    const preferenceSource = opt.getMeta ? undefined : createDefaultWebPreferenceSource(getMeta);
    const styleSupportSource = opt.getMeta
      ? undefined
      : createDefaultWebStyleSupportSource(getMeta);
    const viewportSource = opt.getMeta ? undefined : createDefaultWebViewportSource(getMeta);
    const exposeStateWebMode = opt.exposeStateWebMode;
    const scrollProjection = opt.scrollProjection;
    const autoUpdate = opt.autoUpdateOnPropsChange ?? true;
    const textControl = getModuleDeclaration(proto, TEXT_CONTROL_DECLARATION)?.config;
    const textControlRootTag = textControl
      ? resolveWebTextControlLocalName(textControl)
      : undefined;
    const imageView = getModuleDeclaration(proto, IMAGE_VIEW_DECLARATION)?.config;
    const imageViewRootTag = imageView ? resolveWebImageLocalName() : undefined;
    const nativeLink = getModuleDeclaration(proto, NATIVE_LINK_DECLARATION)?.config;
    const nativeLinkRootTag = nativeLink ? resolveWebNativeLinkLocalName() : undefined;
    if ([textControlRootTag, imageViewRootTag, nativeLinkRootTag].filter(Boolean).length > 1) {
      throw new Error(
        '[React Adapter] text-control, image-view and native-link declarations cannot share a root.'
      );
    }
    const declaredRootTag = textControlRootTag ?? imageViewRootTag ?? nativeLinkRootTag;
    if (declaredRootTag && opt.rootTag && opt.rootTag !== declaredRootTag) {
      const declarationName = textControlRootTag
        ? 'text-control'
        : imageViewRootTag
          ? 'image-view'
          : 'native-link';
      throw new Error(
        `[React Adapter] ${declarationName} declaration conflicts with rootTag: ${opt.rootTag}`
      );
    }
    const rootTag = declaredRootTag ?? opt.rootTag ?? 'div';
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
    const Component = runtime.forwardRef((props: ReactAdapterProps<Props>, ref: any) => {
      const rootRef = runtime.useRef<HTMLElement | null>(null);
      const paintRefsRef = runtime.useRef(new Map<object, (el: HTMLElement | null) => void>());
      const warnedHostPropsRef = runtime.useRef(new Set<string>());
      // React reconciles native defaults and an input's submission name. Keep
      // both aligned with the Text Control patch that owns the physical editor.
      const [textControlDefaultValue, setTextControlDefaultValue] = runtime.useState<
        string | undefined
      >(undefined);
      const [textControlName, setTextControlName] = runtime.useState<string | undefined>(undefined);
      const portalOriginRef = runtime.useRef<HTMLElement | null>(null);
      // React owns the children, while this Adapter owns one stable portal
      // mount. Relocating the mount keeps createPortal's container identity and
      // therefore does not replace the physical host or its event capabilities.
      const portalMountRef = runtime.useRef<HTMLElement | null>(null);
      // Resolve the author's actual Document from the origin marker before
      // committing content. While this is null the render emits only that
      // marker, never an inline copy of the portaled subtree. Guessing the
      // ambient document would route iframe content to the wrong body and
      // acquire view capabilities again when the real document arrives.
      const [portalDocument, setPortalDocument] = runtime.useState<Document | null>(null);
      runtime.useLayoutEffect(() => {
        const origin = portalOriginRef.current;
        // A live physical epoch keeps its original document and destination.
        // An adopted origin is reconciled only after that portal is retired.
        if (
          origin?.isConnected &&
          !portalMountRef.current &&
          origin.ownerDocument !== portalDocument
        )
          setPortalDocument(origin.ownerDocument);
      });
      const portalProjectionRef = runtime.useRef<{
        host: HTMLElement;
        destination: HTMLElement;
        registration: object | null;
        material: ReturnType<typeof beginWebPortalMaterialEpoch>;
      } | null>(null);
      const refreshPortalDestination = () => {
        const host = rootRef.current;
        const mount = portalMountRef.current;
        if (!mount) return;
        if (!host || host.parentNode !== mount || !portalOriginRef.current?.isConnected) {
          const previous = portalProjectionRef.current;
          portalProjectionRef.current = null;
          previous?.material.release();
          if (!portalProjectionRef.current && portalMountRef.current === mount) {
            mount.remove();
            // A later physical epoch must reacquire the connected author's
            // Document instead of reopening through this retired container.
            portalMountRef.current = null;
            setPortalDocument(null);
          }
          return;
        }
        const registryRevision = getWebPortalDestinationGeneration();
        const { destination, registration } = resolveWebPortalDestinationBinding(
          portalOriginRef.current,
          host
        );
        if (
          registryRevision !== getWebPortalDestinationGeneration() ||
          rootRef.current !== host ||
          portalMountRef.current !== mount
        )
          return;
        const fixed = portalProjectionRef.current;
        if (fixed?.host === host) {
          if (
            fixed.destination !== destination ||
            fixed.registration !== registration ||
            mount.parentNode !== fixed.destination
          )
            fixed.material.suspend();
          return;
        }
        portalProjectionRef.current = null;
        fixed?.material.release();
        if (
          rootRef.current !== host ||
          portalMountRef.current !== mount ||
          portalProjectionRef.current !== null ||
          registryRevision !== getWebPortalDestinationGeneration()
        )
          return;
        const material = beginWebPortalMaterialEpoch(host);
        if (
          rootRef.current !== host ||
          portalMountRef.current !== mount ||
          portalProjectionRef.current !== null ||
          registryRevision !== getWebPortalDestinationGeneration()
        ) {
          material.release();
          return;
        }
        portalProjectionRef.current = { host, destination, registration, material };
        if (mount.parentNode !== destination) destination.appendChild(mount);
        if (
          rootRef.current !== host ||
          portalMountRef.current !== mount ||
          mount.parentNode !== destination
        ) {
          if (portalProjectionRef.current?.material === material)
            portalProjectionRef.current = null;
          material.release();
          return;
        }
        material.commitProjection();
        if (
          portalProjectionRef.current?.material === material &&
          mount.parentNode === destination
        ) {
          notifyPortalSubtreeReadiness(
            host,
            () =>
              portalProjectionRef.current?.material === material && mount.parentNode === destination
          );
          if (
            portalProjectionRef.current?.material === material &&
            mount.parentNode === destination
          )
            notifyWebPortalProjection(host);
        }
      };
      runtime.useLayoutEffect(() => {
        const off = subscribeWebPortalDestinations(refreshPortalDestination);
        return () => {
          off();
          const previous = portalProjectionRef.current;
          portalProjectionRef.current = null;
          previous?.material.release();
          if (!portalProjectionRef.current) portalMountRef.current?.remove();
        };
      }, []);
      runtime.useLayoutEffect(refreshPortalDestination);
      const instanceTokenRef = runtime.useRef(createLogicalInstance(proto as Prototype<any>));
      const parentToken =
        logicalOwnerContext && runtime.useContext
          ? (runtime.useContext(logicalOwnerContext) as ReturnType<
              typeof createLogicalInstance
            > | null)
          : null;
      const supportsOwnerContext = !!logicalOwnerContext && !!runtime.useContext;
      if (logicalOwnerContext && runtime.useContext) {
        bindLogicalParent(instanceTokenRef.current, parentToken, { authority: 'owner' });
      }
      // Keep the template and its acknowledgment identity in one React update.
      const [renderCommit, setRenderCommit] = runtime.useState<{
        children: any;
        version: number;
        decoration?: WebOwnedDecorationStage;
      }>({ children: null, version: 0 });
      const hostTokenRevisionRef = runtime.useRef(0);
      const [hostStyleRevision, setHostStyleRevision] = runtime.useState(0);
      const [shouldExist, setShouldExist] = runtime.useState(!supportsOwnerContext);
      const [ownerInitialized, setOwnerInitialized] = runtime.useState(!supportsOwnerContext);
      const projectionReadyRef = runtime.useRef(false);
      const viewReadyRef = runtime.useRef(false);
      const focusTargetReadyListenersRef = runtime.useRef<Set<() => void>>(new Set());
      const focusTargetRetryScheduledRef = runtime.useRef(false);
      const focusTargetRetryCountRef = runtime.useRef(0);
      const focusIntentStateRef = runtime.useRef<FocusIntentState>({});
      const portalIsCommitted = () => {
        if (
          ownerRef.current?.session?.caps.getPort<OverlayPort>('overlay')?.getConfig().portal !==
            true ||
          typeof runtime.createPortal !== 'function'
        )
          return true;
        const projection = portalProjectionRef.current;
        const mount = portalMountRef.current;
        return (
          !!projection &&
          projection.host === rootRef.current &&
          mount?.parentNode === projection.destination &&
          projection.host.parentNode === mount
        );
      };
      const notifyFocusTargetReady = () => {
        const target = rootRef.current;
        if (
          !portalIsCommitted() ||
          !viewReadyRef.current ||
          !eventGateRef.current?.isEnabled() ||
          !target?.isConnected
        ) {
          return;
        }
        let failed = false;
        let firstError: unknown;
        for (const listener of Array.from(focusTargetReadyListenersRef.current)) {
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
      };

      const controllerRef = runtime.useRef<RuntimeController | null>(null);
      const eventGateRef = runtime.useRef<ReturnType<typeof createEventGate> | null>(null);
      const exposesRef = runtime.useRef<Record<string, unknown>>({});
      const invokeInCallbackScopeRef = runtime.useRef<((fn: () => void) => void) | null>(null);
      const scopedExposesReaderRef = runtime.useRef(
        createScopedExposesReader(() => invokeInCallbackScopeRef.current)
      );

      const propsRef = runtime.useRef<ReactAdapterProps<Props>>(props);
      propsRef.current = props;
      const eventCallbacksRef = runtime.useRef<Record<string, (payload?: unknown) => void>>({});
      eventCallbacksRef.current = collectEventCallbacks(props);

      const subsRef = runtime.useRef<Set<() => void>>(new Set());
      const rawPropsSourceRef = runtime.useRef<RawPropsSource<Props> | null>(null);
      const deliveredRawPropsRef = runtime.useRef<Record<string, unknown> | null>(null);

      const viewGenerationRef = runtime.useRef(0);
      const decorationViewRef = runtime.useRef<{
        stage: WebOwnedDecorationStage;
        blueprint: TemplateChildren;
        generation: number;
        root: HTMLElement | null;
        document: Document | null;
        session: ReturnType<typeof createReactHostSession<Props>> | null;
        port: FeedbackPort;
        lease: object;
        committed: boolean;
      } | null>(null);
      const pendingCommitRef = runtime.useRef<{
        signal: CommitSignal | null;
        version: number;
        viewGeneration: number;
        root: HTMLElement | null;
        styleRevision: number;
        decoration?: WebOwnedDecorationStage;
        decorationLease?: object;
      } | null>(null);
      const commitVersionRef = runtime.useRef(0);
      const pendingRevealStyleRevisionRef = runtime.useRef<number | null>(null);
      const revealGenerationRef = runtime.useRef(0);
      const hostSessionRef = runtime.useRef<ReturnType<
        typeof createReactHostSession<Props>
      > | null>(null);
      const ownerRef = runtime.useRef<ReturnType<typeof createViewEpochOwner<Props>> | null>(null);
      if (!ownerRef.current) {
        ownerRef.current = createViewEpochOwner<Props>({ prototypeName: proto.name });
      }
      const ownerDisposalRef = runtime.useRef<ReturnType<
        typeof createDeferredOwnerDisposal
      > | null>(null);
      if (!ownerDisposalRef.current) {
        ownerDisposalRef.current = createDeferredOwnerDisposal(() => ownerRef.current?.dispose());
      }
      const boundRootRef = runtime.useRef<HTMLElement | null>(null);

      if (!rawPropsSourceRef.current) {
        rawPropsSourceRef.current = {
          debugName: `${proto.name}#raw-props`,
          get() {
            const nextProps = withoutInstanceAssociations(
              getProps(propsRef.current)
            ) as Partial<Props>;
            return nextProps as Readonly<Props & PropsBaseType>;
          },
          subscribe(cb) {
            subsRef.current.add(cb);
            return () => subsRef.current.delete(cb);
          },
        };
      }

      // One public handle per adapter instance. React re-runs the imperative
      // handle effect whenever the consumer's ref identity changes, so the
      // factory must hand back the same object every time: consumers reserve
      // real instance identity, not a per-render wrapper. The handle keeps
      // reading the live controller, exposes and callback-scope refs.
      const handleRef = runtime.useRef<{
        update: () => void;
        getExposes: () => Record<string, unknown>;
        invokeInCallbackScope: (fn: () => void) => void;
      } | null>(null);
      if (!handleRef.current) {
        handleRef.current = {
          update: () => controllerRef.current?.update(),
          getExposes: () => scopedExposesReaderRef.current.read(exposesRef.current ?? {}),
          invokeInCallbackScope: (fn: () => void) => invokeInCallbackScopeRef.current?.(fn),
        };
      }

      runtime.useImperativeHandle(ref, () => handleRef.current!, []);

      // Automatic delivery participates in the host commit; manual mode keeps
      // its existing passive invalidation boundary. Publishing manual raw props
      // earlier can let a later host-layout callback synchronize them before the
      // author's explicit update, even without calling update here.
      const deliverRawProps = () => {
        controllerRef.current?.applyInstanceAssociations(
          propsRef.current.instanceAssociations ?? {}
        );
        const nextRawProps = snapshotRawProps(
          withoutInstanceAssociations(getProps(propsRef.current))
        );
        const previousRawProps = deliveredRawPropsRef.current;
        deliveredRawPropsRef.current = nextRawProps;
        const declaredProps = ownerRef.current?.session?.kernel?.run?.props.get();
        if (declaredProps)
          diagnoseHostProps(proto.name, nextRawProps, declaredProps, warnedHostPropsRef.current);
        if (previousRawProps && hasSameRawProps(previousRawProps, nextRawProps)) return;

        for (const cb of subsRef.current) cb();
        if (autoUpdate) controllerRef.current?.update();
      };
      // Keep hook order unconditional. Only one phase delivers this snapshot.
      runtime.useLayoutEffect(() => {
        if (autoUpdate) deliverRawProps();
      }, [props, autoUpdate]);
      runtime.useEffect(() => {
        if (!autoUpdate) deliverRawProps();
      }, [props, autoUpdate]);

      const createHostSession = (
        wiring: Parameters<typeof createReactHostSession<Props>>[0]['wiring'],
        initialMount: 'eager' | 'manual'
      ) =>
        createReactHostSession({
          proto,
          schedule,
          rawPropsSource: rawPropsSourceRef.current as RawPropsSource<Props>,
          getInstanceAssociations: () => propsRef.current.instanceAssociations ?? {},
          viewOperations: { capture: () => ownerRef.current?.captureViewOperation() ?? null },
          wiring,
          eventGate: {
            disable: () => eventGateRef.current?.disable(),
            dispose: () => ownerRef.current?.disposeView(),
          },
          router: {
            dispose: () => ownerRef.current?.disposeView(),
          },
          onLifecycleCheckpoint: opt.diagnostics?.onLifecycleCheckpoint,
          onLifecycleEvent: opt.diagnostics?.onLifecycleEvent,
          onCommit: (children, signal) => {
            const root = rootRef.current;
            const generation = viewGenerationRef.current;
            const previousVersion = commitVersionRef.current;
            const session = ownerRef.current?.session ?? null;
            const caps = session?.caps;
            const targets = collectWebOwnedDecorationTargets(children);
            const feedback = caps?.getFacades().feedback as FeedbackFacade | undefined;
            const port = caps?.getPort<FeedbackPort>('feedback');
            const lease = targets.length ? port?.captureDecorationLease?.() : undefined;
            const previous = decorationViewRef.current;
            let next = previous?.committed ? previous : null;
            let decoration: WebOwnedDecorationStage | undefined;
            if (next) {
              feedback?.style.validateDecorationTemplate(targets);
              if (!equalOwnedTemplateBlueprint(next.blueprint, children))
                throw new Error('[owned-decoration] structural rebind unsupported');
              if (
                !root ||
                next.root !== root ||
                next.document !== root.ownerDocument ||
                next.generation !== generation ||
                next.session !== session ||
                next.port !== port ||
                next.lease !== lease ||
                !ownerRef.current?.hasView
              )
                throw new Error('[React Adapter] stale decoration reuse');
              next.stage.assertReusable(root);
              decoration = next.stage;
            } else {
              decoration = targets.length
                ? createWebOwnedDecorationStage(
                    targets,
                    (ids) => {
                      if (!feedback)
                        throw new Error('[React Adapter] owned-decoration unavailable');
                      feedback.style.validateDecorationTemplate(ids);
                    },
                    { portal: !!caps?.getPort<OverlayPort>('overlay')?.getConfig().portal }
                  )
                : undefined;
              if (!targets.length) feedback?.style.validateDecorationTemplate([]);
              if (decoration) {
                if (!port || !lease)
                  throw new Error('[React Adapter] owned-decoration unavailable');
                next = {
                  stage: decoration,
                  blueprint: children,
                  generation,
                  root,
                  document: root?.ownerDocument ?? null,
                  session,
                  port,
                  lease,
                  committed: false,
                };
              }
            }
            // Validate before publication. Cache only the blueprint and physical
            // stage: fresh VNodes must still project this render's caller children.
            renderTemplateToReact({ createElement: () => null }, children, {
              authoredChild,
              decoration,
              paintRefs: null,
            });
            if (
              decoration &&
              (rootRef.current !== root ||
                viewGenerationRef.current !== generation ||
                commitVersionRef.current !== previousVersion ||
                decorationViewRef.current !== previous ||
                ownerRef.current?.session !== session ||
                port?.captureDecorationLease?.() !== lease)
            )
              throw new Error('[React Adapter] stale decoration commit');
            if (previous !== next) previous?.stage.retire();
            decorationViewRef.current = next;
            const version = ++commitVersionRef.current;
            pendingCommitRef.current = {
              signal,
              version,
              viewGeneration: generation,
              root,
              styleRevision: hostTokenRevisionRef.current,
              decoration,
              decorationLease: lease,
            };
            setRenderCommit({ children, version, decoration });
          },
          onAfterUnmount: () => {
            scopedExposesReaderRef.current.invalidate();
            invokeInCallbackScopeRef.current = null;
            hostSessionRef.current = null;
            controllerRef.current = null;
            exposesRef.current = {};
          },
          initialMount,
        });

      runtime.useLayoutEffect(() => {
        if (!supportsOwnerContext) return;
        let hostSession = ownerRef.current?.session;
        if (!hostSession) {
          const ownerModules = createReactOwnerModules({
            ownedDecoration,
            instanceToken: instanceTokenRef.current,
            emit: (key, payload) => {
              eventCallbacksRef.current[key]?.(payload);
            },
            rawPropsSource: rawPropsSourceRef.current as RawPropsSource<Props>,
            getMeta,
            colorSchemeSource,
            preferenceSource,
            styleSupportSource,
            viewportSource,
            setExposes: (record) => {
              exposesRef.current = record;
            },
            runInCallbackScope: (fn) => {
              const invoke = invokeInCallbackScopeRef.current;
              if (invoke) invoke(fn);
              else fn();
            },
            overlayLayerScheduler,
          });
          hostSession = ownerRef.current!.initialize({
            modules: ownerModules,
            createSession: (wiring) => createHostSession(wiring, 'manual'),
            onViewIntent: (snapshot) => {
              setShouldExist(snapshot.present);
            },
          });
        }

        hostSessionRef.current = hostSession as ReturnType<typeof createReactHostSession<Props>>;
        controllerRef.current = hostSession.controller as RuntimeController;
        invokeInCallbackScopeRef.current = hostSession.invokeInCallbackScope;
        const initialIntent = hostSession.viewIntent.getSnapshot();
        setShouldExist(initialIntent.present);
        // An initially absent owner keeps the same false intent. Publish its
        // completed initialization independently so React can reconcile the
        // retained Overlay shell and authored children without mounting its view.
        setOwnerInitialized(true);
      }, []);

      runtime.useLayoutEffect(() => {
        if (!shouldExist) {
          const detachedEl = rootRef.current;
          if (detachedEl) installViewVisibilityRule(detachedEl.ownerDocument);
          detachedEl?.setAttribute(PUI_VIEW_PENDING_ATTR, '');
          revealGenerationRef.current += 1;
          detachedEl?.removeAttribute(PUI_VIEW_REVEALING_ATTR);
          eventGateRef.current?.disable?.();
          if (ownerRef.current?.hasView) void ownerRef.current.detachView();
          pendingRevealStyleRevisionRef.current = null;
          projectionReadyRef.current = false;
          viewReadyRef.current = false;
          return;
        }

        const rootEl = rootRef.current;
        if (!rootEl) return;

        installViewVisibilityRule(rootEl.ownerDocument);

        try {
          markProtoInstance(rootEl, proto as Prototype<any>, instanceTokenRef.current);
        } catch (error) {
          // Marker publication can replay a pending request before a view
          // disposer exists. Roll back only this root, retaining the first error.
          try {
            unbindProtoInstance(instanceTokenRef.current, rootEl);
          } catch {
            /* original error wins */
          }

          throw error;
        }
        boundRootRef.current = rootEl;

        const eventGate = createEventGate();
        eventGateRef.current = eventGate;

        const eventPort = hostSessionRef.current?.caps.getPort<EventPort>('event');
        const router = createWebProtoEventRouter({
          rootRegistrations: eventPort,
          globalKeyDown: eventPort?.hasGlobalRegistration?.('key.down') !== false,
          globalKeyUp: eventPort?.hasGlobalRegistration?.('key.up') !== false,
          rootEl,
          instanceToken: instanceTokenRef.current,
          resolveSemanticEventRoute: resolveLogicalTriggerEventRouteForTarget,
          isSemanticEventRouteCandidate: isLogicalEventRouteCandidate,
          globalEl:
            rootEl.ownerDocument?.defaultView ?? (typeof window === 'undefined' ? rootEl : window),
          isEnabled: () => eventGate.isEnabled?.() ?? true,
        });
        bindLogicalEventTarget(instanceTokenRef.current, router.rootTarget);
        const viewGeneration = ++viewGenerationRef.current;
        let viewDisposed = false;
        let ownedStyle: string | null = null;
        let focusRetryGeneration = 0;
        let releaseRequestedTargetReady: (() => void) | undefined;
        const releaseNativeReadiness = registerNativeFocusReadiness(
          instanceTokenRef.current,
          {
            isReady: () =>
              !viewDisposed &&
              viewReadyRef.current &&
              portalIsCommitted() &&
              eventGate.isEnabled() &&
              rootRef.current === rootEl &&
              rootEl.isConnected &&
              !rootEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`) &&
              !rootEl.closest(`[${PUI_VIEW_PENDING_ATTR}]`) &&
              rootEl.ownerDocument?.defaultView?.getComputedStyle?.(rootEl)?.visibility !==
                'hidden',
            subscribe: (listener) => {
              focusTargetReadyListenersRef.current.add(listener);
              return () => focusTargetReadyListenersRef.current.delete(listener);
            },
          },
          { deferPublication: true }
        );
        const releasePortalReadiness = registerPortalViewReadiness(rootEl, () => {
          if (
            !viewDisposed &&
            viewGenerationRef.current === viewGeneration &&
            boundRootRef.current === rootEl &&
            eventGateRef.current === eventGate &&
            rootRef.current === rootEl
          )
            notifyFocusTargetReady();
        });
        const disposeView = () => {
          if (viewDisposed) return;
          viewDisposed = true;
          if (decorationViewRef.current?.generation === viewGeneration) {
            decorationViewRef.current.stage.retire();
            decorationViewRef.current = null;
          }
          if (viewGenerationRef.current === viewGeneration) {
            viewGenerationRef.current += 1;
            paintRefsRef.current.clear();
            pendingCommitRef.current = null;
            pendingRevealStyleRevisionRef.current = null;
            projectionReadyRef.current = false;
            viewReadyRef.current = false;
          }
          const releases = [
            releasePortalReadiness,
            () => {
              if (ownedStyle !== null && rootEl.getAttribute('data-pui-style') === ownedStyle)
                rootEl.removeAttribute('data-pui-style');
            },
            () => eventGate.disable(),
            () => eventGate.dispose(),
            () => {
              const release = releaseRequestedTargetReady;
              releaseRequestedTargetReady = undefined;
              release?.();
            },
            () => unbindLogicalEventTarget(instanceTokenRef.current, router.rootTarget),
            () => router.dispose(),
            () => unbindProtoInstance(instanceTokenRef.current, rootEl),
            () => {
              if (boundRootRef.current === rootEl) boundRootRef.current = null;
              if (eventGateRef.current === eventGate) {
                eventGateRef.current = null;
                focusTargetRetryScheduledRef.current = false;
              }
            },
            // Publish invalidation after releasing old bindings. Pending focus
            // callbacks may throw; every old-view release must still complete.
            releaseNativeReadiness,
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

        const effectsPort = createReactEffectsPort((tokens) => {
          if (viewDisposed || rootRef.current !== rootEl) return;
          // Positioning and visual providers can measure this view during the
          // same Effects transaction. React acknowledges the revision later.
          ownedStyle = serializeStyleTokens(tokens) ?? null;
          if (ownedStyle === null) rootEl.removeAttribute('data-pui-style');
          else if (rootEl.getAttribute('data-pui-style') !== ownedStyle)
            rootEl.setAttribute('data-pui-style', ownedStyle);
          if (viewDisposed || rootRef.current !== rootEl) return;
          setHostStyleRevision(++hostTokenRevisionRef.current);
        });

        const rawPropsSource = rawPropsSourceRef.current as RawPropsSource<Props>;
        const modules = createReactModules({
          ownedDecoration,
          getPortalOrigin: () => portalOriginRef.current,
          el: rootEl,
          instanceToken: instanceTokenRef.current,
          router,
          emit: (key, payload) => {
            eventCallbacksRef.current[key]?.(payload);
          },
          rawPropsSource,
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
          getMeta,
          colorSchemeSource,
          preferenceSource,
          styleSupportSource,
          viewportSource,
          exposeStateWebMode,
          scrollProjection,
          setTextControlDefaultValue: (defaultValue, name) => {
            if (typeof defaultValue === 'string') setTextControlDefaultValue(defaultValue);
            if (typeof name === 'string') setTextControlName(name);
          },
          setExposes: (record) => {
            exposesRef.current = record;
          },
          runInCallbackScope: (fn) => {
            const invoke = invokeInCallbackScopeRef.current;
            if (invoke) {
              invoke(fn);
              return;
            }
            fn();
          },
          // A child of a detached ancestor still mounts and attaches its own
          // view, so readiness has to consult the subtree, not just this host.
          // Physical/A11y binding and blur use the committed view. Acquisition
          // separately applies the native or entry owner's observation gate;
          // programmatic requests retain their synchronous Module-fact rule.
          // A pending reveal must not withdraw an already committed A11y target.
          isViewReady: () =>
            projectionReadyRef.current &&
            portalIsCommitted() &&
            !viewDisposed &&
            !rootRef.current?.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
          // Entry does not own descendant facts. Wait for the actual target's
          // event owner without gating the shared physical target getter.
          isEntryAcquisitionReady: (target) => {
            releaseRequestedTargetReady?.();
            releaseRequestedTargetReady = undefined;
            if (isFocusTargetOwnerReady(target)) return true;
            releaseRequestedTargetReady = subscribeFocusTargetOwnerReady(target, () => {
              if (viewDisposed) return;
              releaseRequestedTargetReady?.();
              releaseRequestedTargetReady = undefined;
              notifyFocusTargetReady();
            });
            return false;
          },
          focusIntentState: focusIntentStateRef.current,
          onFocusIntent: () => {
            focusTargetRetryCountRef.current = 0;
            focusRetryGeneration += 1;
            focusTargetRetryScheduledRef.current = false;
          },
          onFocusPendingReleased: () => {
            focusRetryGeneration += 1;
            focusTargetRetryScheduledRef.current = false;
            const release = releaseRequestedTargetReady;
            releaseRequestedTargetReady = undefined;
            release?.();
          },
          onFocusAcquired: () => {
            focusTargetRetryCountRef.current = 0;
            // Completion retires queued work for this intent in the current view.
            focusRetryGeneration += 1;
            focusTargetRetryScheduledRef.current = false;
            releaseRequestedTargetReady?.();
            releaseRequestedTargetReady = undefined;
          },
          getCurrentElement: () => rootRef.current,
          subscribeTargetReady: (listener) => {
            focusTargetReadyListenersRef.current.add(listener);
            return () => focusTargetReadyListenersRef.current.delete(listener);
          },
          retryTargetReady: () => {
            if (
              focusTargetRetryScheduledRef.current ||
              focusTargetRetryCountRef.current >= MAX_FOCUS_TARGET_RETRIES
            ) {
              return;
            }
            focusTargetRetryScheduledRef.current = true;
            focusTargetRetryCountRef.current += 1;
            const generation = focusRetryGeneration;
            scheduleAfterWebLayout(
              rootRef.current,
              () => {
                if (viewDisposed || generation !== focusRetryGeneration) return;
                focusTargetRetryScheduledRef.current = false;
                notifyFocusTargetReady();
              },
              schedule
            );
          },
          overlayLayerScheduler,
        });

        const owner = ownerRef.current!;
        const initialSession = !owner.session;
        try {
          const hostSession = owner.attachView({
            modules,
            disposeView,
            isViewAdmitted: () =>
              !viewDisposed &&
              rootRef.current === rootEl &&
              rootEl.isConnected &&
              !rootEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
            // The optional no-Context runtime constructs its first session
            // here, before its lifetime cleanup effect has mounted. Retain the
            // session before mount can run author render/commit callbacks.
            createSession: (wiring) => {
              try {
                return createHostSession(wiring, 'manual');
              } catch (error) {
                // A partially constructed Runtime has not returned its dispose
                // handle. Revoke the caps already wired into it before view
                // invalidation can call those abandoned subscriptions again.
                try {
                  wiring.afterUnmount();
                } catch {
                  // Preserve the construction error through best-effort release.
                }
                throw error;
              }
            },
          });
          if (initialSession) void hostSession.mount();

          hostSessionRef.current = hostSession;
          controllerRef.current = hostSession.controller as RuntimeController;
          invokeInCallbackScopeRef.current = hostSession.invokeInCallbackScope;

          const { kernel } = hostSession;
          if (kernel && kernel.run) {
            (kernel.run as any).host = { get: () => rootRef.current };
            diagnoseHostProps(
              proto.name,
              rawPropsSource.get(),
              kernel.run.props.get(),
              warnedHostPropsRef.current
            );
          }
          releaseNativeReadiness.publish();
        } catch (error) {
          if (initialSession) {
            // attachView adopts disposeView before creating the session, so
            // even a factory that has not returned can release its acquired
            // host resources. Retire only this captured initial owner; existing
            // owners keep the normal retained/terminal React cleanup path.
            try {
              void owner.dispose().catch(() => {});
            } catch {
              // Cleanup cannot replace the original author callback failure.
            }
          }
          throw error;
        }
      }, [shouldExist, portalDocument]);

      // React StrictMode replays layout effects. Detach immediately so view
      // resources follow the replay, but defer terminal owner disposal by one
      // microtask so an immediate retain can preserve the Proto instance.
      runtime.useLayoutEffect(() => {
        ownerDisposalRef.current?.retain();
        return () => {
          pendingRevealStyleRevisionRef.current = null;
          projectionReadyRef.current = false;
          viewReadyRef.current = false;
          const cleanupRoot = rootRef.current;
          cleanupRoot?.setAttribute(PUI_VIEW_PENDING_ATTR, '');
          revealGenerationRef.current += 1;
          cleanupRoot?.removeAttribute(PUI_VIEW_REVEALING_ATTR);
          try {
            void ownerRef.current?.detachView();
          } finally {
            // A failing readiness observer must not keep a removed instance alive.
            ownerDisposalRef.current?.release();
          }
        };
      }, []);

      runtime.useLayoutEffect(() => {
        const notifyCommittedPortalSubtree = () => {
          const readyHost = rootRef.current;
          if (!readyHost || !readyHost.isConnected) return;
          if (
            portalProjectionRef.current?.host === readyHost &&
            portalMountRef.current?.parentNode === portalProjectionRef.current.destination
          ) {
            const projection = portalProjectionRef.current;
            notifyPortalSubtreeReadiness(
              readyHost,
              () =>
                rootRef.current === readyHost &&
                portalProjectionRef.current === projection &&
                portalMountRef.current?.parentNode === projection.destination
            );
          } else if (
            ownerRef.current?.session?.caps
              .getPort<OverlayPort>('overlay')
              ?.hasPresenceBinding() === true &&
            !readyHost.hasAttribute(PUI_VIEW_DETACHED_ATTR)
          ) {
            notifyPortalSubtreeReadiness(
              readyHost,
              () =>
                rootRef.current === readyHost &&
                readyHost.isConnected &&
                !readyHost.hasAttribute(PUI_VIEW_DETACHED_ATTR)
            );
          }
        };

        const pending = pendingCommitRef.current;
        if (pending) {
          // An earlier layout effect can enqueue a Runtime commit after this
          // render completed. Only the DOM commit containing that template and
          // its baseline style may acknowledge it, including style-free renders.
          if (
            renderCommit.version !== pending.version ||
            viewGenerationRef.current !== pending.viewGeneration ||
            rootRef.current !== pending.root ||
            !pending.root ||
            hostStyleRevision < pending.styleRevision
          ) {
            return;
          }
          if (pending.decoration) {
            const decoration = decorationViewRef.current;
            const session = ownerRef.current?.session;
            const port = session?.caps.getPort<FeedbackPort>('feedback');
            if (
              !decoration ||
              decoration.stage !== pending.decoration ||
              decoration.root !== pending.root ||
              decoration.document !== pending.root.ownerDocument ||
              decoration.generation !== pending.viewGeneration ||
              decoration.session !== session ||
              decoration.port !== port ||
              decoration.lease !== pending.decorationLease ||
              !ownerRef.current?.hasView ||
              !port?.bindDecorations ||
              port.captureDecorationLease?.() !== decoration.lease
            )
              throw new Error('[React Adapter] stale decoration commit');
            if (decoration.committed) decoration.stage.assertReusable(pending.root);
            else
              decoration.stage.bind(pending.root, (bindings) =>
                port.bindDecorations!(bindings, decoration.lease)
              );
            if (
              viewGenerationRef.current !== pending.viewGeneration ||
              rootRef.current !== pending.root ||
              pending.root.ownerDocument !== decoration.document ||
              pendingCommitRef.current !== pending ||
              decorationViewRef.current !== decoration ||
              ownerRef.current?.session !== session ||
              !ownerRef.current?.hasView ||
              port.captureDecorationLease?.() !== decoration.lease
            )
              return;
            // done() may synchronously update again. Publish physical readiness
            // first, and never overwrite a newer cache after that callback.
            decoration.committed = true;
          }
          pendingCommitRef.current = null;
          const wasReady = viewReadyRef.current;
          projectionReadyRef.current = true;

          // Runtime finalizes rule-driven view effects from CommitSignal.done().
          // Keep a newly attached root pending until that flush has reached a
          // later React DOM commit; otherwise the base style becomes visible
          // before its variant, size, and state tokens.
          pending.signal?.done();

          // done can synchronously retire the view or enqueue another template.
          // Never publish readiness on behalf of that newer transaction.
          if (
            viewGenerationRef.current !== pending.viewGeneration ||
            rootRef.current !== pending.root ||
            pendingCommitRef.current
          ) {
            return;
          }

          if (wasReady) {
            if (!pendingCommitRef.current) {
              eventGateRef.current?.enable();
              notifyFocusTargetReady();
              notifyCommittedPortalSubtree();
            }
            return;
          }

          pendingRevealStyleRevisionRef.current = hostTokenRevisionRef.current;
        }

        const requiredStyleRevision = pendingRevealStyleRevisionRef.current;
        if (requiredStyleRevision === null) {
          if (viewReadyRef.current && !pendingCommitRef.current) {
            notifyFocusTargetReady();
            notifyCommittedPortalSubtree();
          }
          return;
        }
        if (
          hostStyleRevision < requiredStyleRevision ||
          hostStyleRevision !== hostTokenRevisionRef.current
        ) {
          return;
        }

        pendingRevealStyleRevisionRef.current = null;
        viewReadyRef.current = true;
        const revealedRoot = rootRef.current;
        const revealGeneration = ++revealGenerationRef.current;
        const presenceBound = ownerRef.current?.session?.caps
          .getPort<OverlayPort>('overlay')
          ?.hasPresenceBinding();
        revealedRoot?.setAttribute(PUI_VIEW_REVEALING_ATTR, presenceBound ? 'presence' : '');
        revealedRoot?.removeAttribute(PUI_VIEW_PENDING_ATTR);
        if (revealedRoot) {
          scheduleAfterWebLayout(
            revealedRoot,
            () => {
              if (
                revealGenerationRef.current === revealGeneration &&
                rootRef.current === revealedRoot &&
                !revealedRoot.hasAttribute(PUI_VIEW_PENDING_ATTR)
              ) {
                revealedRoot.removeAttribute(PUI_VIEW_REVEALING_ATTR);
              }
            },
            schedule
          );
        }
        eventGateRef.current?.enable();
        notifyFocusTargetReady();
        notifyCommittedPortalSubtree();
      }, [renderCommit.version, hostStyleRevision]);

      // A renderer can replace the host element after the Proto commit that
      // first announced readiness. Re-advertise the current ref after every
      // committed render, then once more after the renderer's microtask work,
      // so pending focus requests bind to the element that actually survived.
      runtime.useLayoutEffect(() => {
        const target = rootRef.current;
        if (!viewReadyRef.current || !target?.isConnected) return;
        notifyFocusTargetReady();
        schedule(() => {
          if (rootRef.current === target) notifyFocusTargetReady();
        });
      });

      const rendered = renderTemplateToReact(runtime, renderCommit.children, {
        authoredChild,
        slot: props.children,
        decoration: renderCommit.decoration,
        paintRefs: paintRefsRef.current,
      });
      // Template roots are a static child list. Passing that list as one array
      // makes React treat it as a dynamic collection and warn that anatomy
      // siblings such as Select Value + Chevron need authored keys.
      const renderedChildren = Array.isArray(rendered) ? rendered : [rendered];

      const overlayPort = ownerInitialized
        ? ownerRef.current?.session?.caps.getPort<OverlayPort>('overlay')
        : undefined;
      const portalEnabled =
        shouldExist &&
        overlayPort?.getConfig().portal === true &&
        typeof runtime.createPortal === 'function' &&
        typeof document !== 'undefined';
      if (portalEnabled && portalDocument && !portalMountRef.current) {
        // Origin-first allocation keeps the first physical content root and
        // its owner document stable for the lifetime of this portal epoch.
        const mount = portalDocument.createElement('div');
        mount.dataset.puiPortalMount = '';
        mount.style.display = 'contents';
        portalMountRef.current = mount;
      }
      const portalContainer = portalEnabled ? portalMountRef.current : null;

      // Overlay content is detached, not unmounted, when it is not present: the
      // host element and the authored children stay put so collection members
      // keep registering, and the shared detached rule takes them out of paint,
      // a11y, and tab order. Prototypes that drive presence directly through
      // `lifecycle.setPresent`, such as Tabs Content, keep unmounting.
      const retainsChildren = overlayPort?.hasPresenceBinding() === true;
      const detached = !shouldExist && retainsChildren;
      const content =
        !shouldExist && !detached
          ? null
          : runtime.createElement(
              rootTag,
              {
                ref: rootRef as { current: HTMLElement | null },
                ...(textControlRootTag
                  ? { defaultValue: textControlDefaultValue, name: textControlName }
                  : {}),
                className: mergeHostClassName([
                  props.surfaceClassName,
                  props.hostClassName,
                  props.className,
                ]),
                style: mergeHostStyle([props.surfaceStyle, props.hostStyle, props.style]),
                dir: props.dir,
                'data-pui-root': '',
                [PUI_VIEW_DETACHED_ATTR]: detached ? '' : undefined,
                [PUI_VIEW_PENDING_ATTR]: viewReadyRef.current ? undefined : '',
                'data-demo-ref': props['data-demo-ref' as keyof typeof props] as string | undefined,
              },
              // Without a view there is no template to place the slot into, so the
              // authored children stand in for it.
              ...(shouldExist && (!retainsChildren || portalEnabled || renderCommit.version > 0)
                ? renderedChildren
                : [props.children])
            );
      const portal = portalContainer
        ? runtime.createPortal!(content, portalContainer, 'pui-portal-content')
        : null;
      const origin = portalEnabled
        ? runtime.createElement('span', {
            key: 'pui-portal-origin',
            ref: portalOriginRef,
            hidden: true,
            'aria-hidden': true,
            'data-pui-portal-origin': '',
          })
        : null;
      const projectedContent = portalEnabled
        ? runtime.Fragment
          ? runtime.createElement(runtime.Fragment, null, origin, portal)
          : [origin, portal]
        : content;
      if (!logicalOwnerContext) return projectedContent;
      return runtime.createElement(
        logicalOwnerContext.Provider,
        { value: instanceTokenRef.current },
        projectedContent
      );
    }) as ProtoReactComponent<TProto>;

    Component.displayName = `Proto(${proto.name})`;
    return Component;
  }
  return AdaptToReact;
}

function normalizeRuntime(input: ReactRuntimeInput): ReactRuntime {
  return (input as any).React ?? (input as ReactRuntime);
}

function mergeHostClassName(input: unknown) {
  const values = (Array.isArray(input) ? input : [input])
    .map((value: any) => (typeof value === 'string' ? value.trim() : value))
    .filter((value: any) => {
      if (typeof value === 'string') return value.length > 0;
      return value != null;
    });

  const seen = new Set<string>();
  const out: string[] = [];

  for (const value of values) {
    if (typeof value !== 'string') continue;
    for (const token of value.split(/\s+/)) {
      if (!token || seen.has(token)) continue;
      seen.add(token);
      out.push(token);
    }
  }

  return out.length > 0 ? out.join(' ') : undefined;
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
        if (!raw || !val) continue;
        let key = raw;
        if (!raw.startsWith('--')) {
          const lower = raw.toLowerCase();
          key =
            lower === 'float'
              ? 'cssFloat'
              : lower
                  .replace(/^-ms-/, 'ms-')
                  .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
        }
        out[key] = val;
      }
      return;
    }
    if (typeof value === 'object') Object.assign(out, value);
  };
  collect(input);
  return Object.keys(out).length > 0 ? out : undefined;
}

function serializeStyleTokens(tokens: string[]) {
  return tokens.length > 0 ? tokens.join(' ') : undefined;
}

function collectEventCallbacks(
  props: Record<string, unknown>
): Record<string, (payload?: unknown) => void> {
  const out: Record<string, (payload?: unknown) => void> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!isFrameworkEventProp(key, value)) continue;
    const eventKey = fromHandlerPropName(key);
    if (!eventKey) continue;
    out[eventKey] = value as (payload?: unknown) => void;
  }
  return out;
}

function isFrameworkEventProp(key: string, value: unknown) {
  return /^on[A-Z]/.test(key) && typeof value === 'function';
}

function fromHandlerPropName(key: string) {
  const raw = key.slice(2);
  if (!raw) return null;
  return raw[0]!.toLowerCase() + raw.slice(1);
}
