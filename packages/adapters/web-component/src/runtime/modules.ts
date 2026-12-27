import { getElementSurfaceTarget } from '../props';
import type { WebShaderHostOptions } from '@proto.ui/adapter-base';
import { subscribeScrollTarget } from './scroll-target';
import { createWebPresencePresentationSink } from '@proto.ui/adapter-base';
import { createWebRootMotionSink, createWebShaderPresentationSink } from '@proto.ui/adapter-base';
import { ROOT_MOTION_SINK_CAP, SHADER_PRESENTATION_SINK_CAP } from '@proto.ui/module-feedback';
import {
  PRESENCE_PRESENTATION_SINK_CAP,
  PRESENCE_RUN_IN_CALLBACK_CAP,
  type PresencePresentationSink,
} from '@proto.ui/module-feedback';
import { createWebResidentMotionSink, type WebResidentMotionOptions } from '@proto.ui/adapter-base';
import { RESIDENT_MOTION_SINK_CAP, OWNED_DECORATION_CAP } from '@proto.ui/module-feedback';
import {
  NATIVE_LINK_HOST_CAP,
  NATIVE_LINK_RUN_IN_CALLBACK_CAP,
  createWebNativeLinkHost,
} from '@proto.ui/module-native-link';
import { AXIS_INPUT_HOST_CAP, AXIS_INPUT_RUN_IN_CALLBACK_CAP } from '@proto.ui/module-axis-input';
import { createWebAxisInputHost } from '@proto.ui/adapter-base';
import { isWebFocusTargetActive, orderFocusTargetsByDocument } from '@proto.ui/adapter-base';
import {
  CONTROL_LABEL_HOST_CAP,
  CONTROL_LABEL_RUN_IN_CALLBACK_CAP,
  createWebControlLabelHost,
} from '@proto.ui/module-control-label';
import {
  cancelWebEventDefaultAction,
  createCapsWiring,
  retainWebPortalDirection,
  createWebMoveGestureHost,
  type HostSurfaceProjection,
  type LogicalInstanceToken,
} from '@proto.ui/adapter-base';
import {
  HOST_ELEMENT_CAP,
  type CapEntries,
  type EffectsPort,
  type FocusRequestOptions,
  type ScrollProjectionPreference,
} from '@proto.ui/core';
import {
  createDomOrderObserver,
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_ORDER_OBSERVER_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_MERGE_GROUP_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { A11Y_PROJECT_CAP, createWebA11yProjector } from '@proto.ui/module-a11y';
import { createWebBoundaryHostBridge, BOUNDARY_HOST_BRIDGE_CAP } from '@proto.ui/module-boundary';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  EFFECTS_CAP,
  VISUAL_FEEDBACK_SINK_CAP,
  type VisualFeedbackSink,
} from '@proto.ui/module-feedback';
import {
  MATERIAL_BINDING_FACTORY_CAP,
  type MaterialBindingFactory,
} from '@proto.ui/module-feedback/internal/runtime-cap';
import {
  FINAL_STYLE_SINK_CAP,
  type FinalStyleSink,
} from '@proto.ui/module-feedback/internal/final-style-sink';
import {
  EVENT_CANCEL_DEFAULT_ACTION_CAP,
  EVENT_GLOBAL_TARGET_CAP,
  EVENT_GLOBAL_INPUT_SCOPE_CAP,
  EVENT_ROOT_TARGET_CAP,
} from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import {
  createExposeStateWebNameMap,
  createExposeStateWebNativeVariantPolicy,
  EXPOSE_STATE_WEB_MAP_CAP,
  EXPOSE_STATE_WEB_MIRROR_TARGETS_CAP,
  EXPOSE_STATE_WEB_MODE_CAP,
} from '@proto.ui/module-expose-state-web';
import {
  FOCUS_BLUR_CAP,
  FOCUS_RELEASE_PENDING_CAP,
  type FocusRequestKind,
  FOCUS_INSTANCE_TOKEN_CAP,
  FOCUS_IS_NATIVELY_FOCUSABLE_CAP,
  FOCUS_ORDER_CAP,
  FOCUS_PARENT_CAP,
  FOCUS_RESOLVE_ENTRY_TARGET_CAP,
  FOCUS_REQUEST_FOCUS_CAP,
  FOCUS_ROOT_TARGET_CAP,
  FOCUS_RUN_IN_CALLBACK_CAP,
  FOCUS_SET_ENTRY_FOCUSABLE_CAP,
  FOCUS_SET_FOCUSABLE_CAP,
  FOCUS_TARGET_READY_CAP,
  FOCUS_SAMPLE_SCOPE_TARGETS_CAP,
} from '@proto.ui/module-focus';
import { nativeFocusOptions } from '@proto.ui/module-focus/web';
import {
  createWebHitParticipationHostBridge,
  HIT_PARTICIPATION_HOST_BRIDGE_CAP,
} from '@proto.ui/module-hit-participation';
import {
  OVERLAY_GLOBAL_MOUNT_CAP,
  OVERLAY_LAYER_SCHEDULER_CAP,
  OVERLAY_MODAL_CAP,
  createWebOverlayModal,
  type OverlayModal,
  type OverlayLayerScheduler,
} from '@proto.ui/module-overlay';
import {
  CONTEXT_MENU_INPUT_HOST_CAP,
  CONTEXT_MENU_INPUT_RUN_IN_CALLBACK_CAP,
  createWebContextMenuInputHost,
  AVAILABLE_SPACE_HOST_CAP,
  createWebAvailableSpaceHost,
  ANCHORED_POSITION_HOST_CAP,
  createFloatingUiAnchoredPositionHost,
} from '@proto.ui/module-positioning';
import {
  createWebTextControlHost,
  TEXT_CONTROL_HOST_CAP,
  TEXT_CONTROL_RUN_IN_CALLBACK_CAP,
  type WebTextControl,
} from '@proto.ui/module-text-control';
import {
  createWebImageViewHost,
  IMAGE_VIEW_HOST_CAP,
  IMAGE_VIEW_RUN_IN_CALLBACK_CAP,
} from '@proto.ui/module-image-view';
import { type RawPropsSource, RAW_PROPS_SOURCE_CAP } from '@proto.ui/module-props';
import { RULE_EXPOSE_STATE_WEB_NATIVE_VARIANT_POLICY_CAP } from '@proto.ui/module-rule-expose-state-web';
import {
  RULE_META_GET_CAP,
  RULE_META_COLOR_SCHEME_SOURCE_CAP,
  RULE_META_PREFERENCE_SOURCE_CAP,
  RULE_META_STYLE_SUPPORT_SOURCE_CAP,
  RULE_META_VIEWPORT_SOURCE_CAP,
  type StyleSupportInvalidationSource,
  type ViewportInvalidationSource,
  type PreferenceInvalidationSource,
  type ColorSchemeInvalidationSource,
} from '@proto.ui/module-rule-meta';
import { createBoundWebScrollSurfaceHost, SCROLL_SURFACE_HOST_CAP } from '@proto.ui/module-scroll';
import { type PropsBaseType } from '@proto.ui/types';
import {
  createWebComponentPortalMount,
  getWebComponentPortalOrigin,
  isWebComponentPortaled,
} from '../portal-mount';
import {
  observeWebComponentRadioFocus,
  sampleWebComponentScopeTargets,
} from '../focus-scope-targets';
import { isWebComponentNativeFocusCandidate as isNativelyFocusable } from '../native-focus-candidate';
import {
  createWebComponentFocusEntryObserver,
  projectFocusable,
  resolveFocusEntryTarget,
} from './focus-entry-observer';

import {
  getLogicalEventTarget,
  getLogicalParent,
  getLogicalPrototype,
  getLogicalRoot,
  getLogicalTriggerSurfaceRoot,
  releaseTriggerSurface,
  mergeLogicalTriggerGroup,
  subscribeLogicalTriggerSurface,
  subscribeFocusSurfaceReady,
  isNativeFocusTargetReady,
} from '../platform/instance-tree';

const TRIGGER_OWNER_MARK = Symbol.for('@proto.ui/as-trigger/confirm-owner');
const WEB_COMPONENT_CONTROL_HOST_OPTIONS = Object.freeze({ stopPropagation: true });

export function createRebindableWebOverlayModal(doc: Document) {
  let currentDocument = doc;
  let current = createWebOverlayModal(doc);
  let locked = false;
  return {
    lock() {
      locked = true;
      current.lock();
    },
    unlock() {
      locked = false;
      current.unlock();
    },
    adoptDocument(nextDocument: Document) {
      if (currentDocument === nextDocument) return;
      current.unlock();
      currentDocument = nextDocument;
      current = createWebOverlayModal(nextDocument);
      if (locked) current.lock();
    },
  } satisfies OverlayModal & { adoptDocument(doc: Document): void };
}

function resolveWebComponentTriggerSurface(
  root: HTMLElement,
  logicalSurface: HTMLElement | null,
  explicitRoot?: HTMLElement
): HTMLElement | null {
  if (explicitRoot) {
    // The group chooses a logical member. Its separately declared carrier,
    // including a split inner surface, remains the sole physical owner.
    return logicalSurface && logicalSurface !== root
      ? (getElementSurfaceTarget(logicalSurface) ?? logicalSurface)
      : explicitRoot;
  }
  if (!(root as unknown as Record<symbol, unknown>)[TRIGGER_OWNER_MARK]) {
    return logicalSurface;
  }

  let surface = root;
  while (true) {
    let next: HTMLElement | null = null;
    for (const candidate of surface.querySelectorAll<HTMLElement>('[data-pui-root]')) {
      if (!(candidate as unknown as Record<symbol, unknown>)[TRIGGER_OWNER_MARK]) continue;
      let parent = candidate.parentElement;
      while (parent && parent !== surface && !parent.hasAttribute('data-pui-root')) {
        parent = parent.parentElement;
      }
      if (parent === surface) {
        next = candidate;
        break;
      }
    }
    if (!next) return surface;
    surface = next;
  }
}

type WebComponentOwnerModulesArgs<Props extends PropsBaseType> = {
  el: HTMLElement;
  /** Explicit Root Surface; el remains the logical boundary and public event sink. */
  rootSurface?: HTMLElement;
  splitSurface?: boolean;
  instanceToken: LogicalInstanceToken;
  rawPropsSource: RawPropsSource<Props>;
  textControlTarget: WebTextControl | null;
  imageViewTarget: HTMLImageElement | null;
  filePickerTarget?: HTMLInputElement | null;
  nativeLinkTarget?: HTMLAnchorElement | null;
  getMeta: (key: string) => unknown;
  colorSchemeSource?: ColorSchemeInvalidationSource;
  preferenceSource?: PreferenceInvalidationSource;
  styleSupportSource?: StyleSupportInvalidationSource;
  viewportSource?: ViewportInvalidationSource;
  exposeStateWebMode?: {
    allowContinuousAttr?: boolean;
    allowStringVar?: boolean;
  };
  setExposes: (record: Record<string, unknown>) => void;
  runInCallbackScope: (fn: () => void) => void;
  overlayLayerScheduler?: OverlayLayerScheduler;
};

function createControlWiring<Props extends PropsBaseType>(
  args: WebComponentOwnerModulesArgs<Props>,
  rawPropsSource: RawPropsSource<Props>,
  physicalControl: () => WebTextControl | null,
  physicalImage: () => HTMLImageElement | null,
  getControlLabelSurface: () => HTMLElement | null,
  subscribeControlLabelSurface?: (listener: () => void) => () => void
) {
  return createCapsWiring()
    .use('control-label', [
      [
        CONTROL_LABEL_HOST_CAP,
        createWebControlLabelHost(getControlLabelSurface, subscribeControlLabelSurface),
      ],
      [CONTROL_LABEL_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
    ])
    .use('text-control', [
      [
        TEXT_CONTROL_HOST_CAP,
        createWebTextControlHost(physicalControl, WEB_COMPONENT_CONTROL_HOST_OPTIONS),
      ],
      [TEXT_CONTROL_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
    ])
    .use('native-link', [
      [NATIVE_LINK_HOST_CAP, createWebNativeLinkHost(() => args.nativeLinkTarget ?? null)],
      [NATIVE_LINK_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
    ])
    .use('image-view', [
      [
        IMAGE_VIEW_HOST_CAP,
        createWebImageViewHost(physicalImage, WEB_COMPONENT_CONTROL_HOST_OPTIONS),
      ],
      [IMAGE_VIEW_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
    ])
    .use('props', [[RAW_PROPS_SOURCE_CAP, rawPropsSource]]);
}

function createExposeEventSink(el: HTMLElement) {
  return (key: string, payload?: unknown, options?: Record<string, unknown>) => {
    el.dispatchEvent(
      new CustomEvent(key, {
        detail: payload,
        bubbles: true,
        cancelable: true,
        ...options,
      })
    );
  };
}

function addExposeStateModules(
  wiring: ReturnType<typeof createCapsWiring>,
  args: WebComponentOwnerModulesArgs<PropsBaseType>,
  mirrorTargets?: () => HTMLElement[]
) {
  const { el, setExposes, exposeStateWebMode } = args;
  return wiring
    .use('expose-state', [
      [
        EXPOSES_RECORD_SINK_CAP,
        (record: Record<string, unknown>) => {
          setExposes(record ?? {});
        },
      ],
    ])
    .use('expose-state-web', () => [
      [HOST_ELEMENT_CAP, el],
      [EXPOSE_STATE_WEB_MAP_CAP, createExposeStateWebNameMap],
      ...(mirrorTargets ? [[EXPOSE_STATE_WEB_MIRROR_TARGETS_CAP, mirrorTargets] as const] : []),
      ...(exposeStateWebMode ? [[EXPOSE_STATE_WEB_MODE_CAP, exposeStateWebMode] as const] : []),
    ]);
}

// Owner and view wiring share these logical capabilities. Only materialized
// views install native Anatomy order observation; preserve that distinction.
function addLogicalModules(
  wiring: ReturnType<typeof createCapsWiring>,
  args: WebComponentOwnerModulesArgs<PropsBaseType>,
  orderObserver?: typeof createDomOrderObserver
) {
  const {
    instanceToken,
    getMeta,
    colorSchemeSource,
    preferenceSource,
    styleSupportSource,
    viewportSource,
  } = args;
  const anatomy: CapEntries[number][] = [
    [ANATOMY_INSTANCE_TOKEN_CAP, instanceToken],
    [ANATOMY_PARENT_CAP, getLogicalParent],
    [ANATOMY_GET_PROTO_CAP, getLogicalPrototype],
    [ANATOMY_ROOT_TARGET_CAP, getLogicalRoot],
  ];
  if (orderObserver) anatomy.push([ANATOMY_ORDER_OBSERVER_CAP, orderObserver]);

  return wiring
    .use('context', [
      [CONTEXT_INSTANCE_TOKEN_CAP, instanceToken],
      [CONTEXT_PARENT_CAP, getLogicalParent],
    ])
    .use('anatomy', anatomy)
    .use('as-trigger', [
      [AS_TRIGGER_INSTANCE_CAP, instanceToken],
      [AS_TRIGGER_PARENT_CAP, getLogicalParent],
      [AS_TRIGGER_MERGE_GROUP_CAP, mergeLogicalTriggerGroup],
      [AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP, getLogicalEventTarget],
      [AS_TRIGGER_GET_PROTO_CAP, getLogicalPrototype],
    ])
    .use('rule-meta', [
      [RULE_META_GET_CAP, getMeta],
      ...(colorSchemeSource
        ? [[RULE_META_COLOR_SCHEME_SOURCE_CAP, colorSchemeSource] as const]
        : []),
      ...(preferenceSource ? [[RULE_META_PREFERENCE_SOURCE_CAP, preferenceSource] as const] : []),
      ...(viewportSource ? [[RULE_META_VIEWPORT_SOURCE_CAP, viewportSource] as const] : []),
      ...(styleSupportSource
        ? [[RULE_META_STYLE_SUPPORT_SOURCE_CAP, styleSupportSource] as const]
        : []),
    ])
    .use('rule-expose-state-web', [
      [RULE_EXPOSE_STATE_WEB_NATIVE_VARIANT_POLICY_CAP, createExposeStateWebNativeVariantPolicy],
    ]);
}

/** Owner/instance capabilities that remain valid without rendered children. */
export function createWebComponentOwnerModules<Props extends PropsBaseType>(
  args: WebComponentOwnerModulesArgs<Props>
) {
  const { el, instanceToken, rawPropsSource } = args;
  const getControlLabelSurface = () => {
    if (args.rootSurface)
      return resolveWebComponentTriggerSurface(
        el,
        getLogicalTriggerSurfaceRoot(instanceToken),
        args.rootSurface
      );
    if (args.textControlTarget) return args.textControlTarget;
    if (args.imageViewTarget) return args.imageViewTarget;
    if (args.filePickerTarget) return args.filePickerTarget;
    if (args.nativeLinkTarget) return args.nativeLinkTarget;
    return resolveWebComponentTriggerSurface(el, getLogicalTriggerSurfaceRoot(instanceToken));
  };
  const getTriggerSurface = () => {
    const surface = getControlLabelSurface();
    return surface?.isConnected ? surface : null;
  };
  const normalizeOwnedSurface = () => {
    const surface = getTriggerSurface();
    if (surface && surface !== el) releaseTriggerSurface(el);
  };
  subscribeLogicalTriggerSurface(instanceToken, normalizeOwnedSurface);
  queueMicrotask(() => queueMicrotask(normalizeOwnedSurface));
  // The custom element is the persistent owner shell, so semantic and
  // expose-state projection remain valid while its internal view is absent.
  const physicalControl = () => args.textControlTarget;
  const physicalImage = () => args.imageViewTarget;

  const wiring = createControlWiring(
    args,
    rawPropsSource,
    physicalControl,
    physicalImage,
    getControlLabelSurface
  )
    // Eligibility is an owner capability available during setup; physical
    // bindings are still acquired only after the complete first view stages.
    .use('feedback', [
      ...((!el.shadowRoot || args.splitSurface) &&
      !args.textControlTarget &&
      !args.imageViewTarget &&
      !args.filePickerTarget &&
      !args.nativeLinkTarget
        ? [[OWNED_DECORATION_CAP, true] as const]
        : []),
    ])
    .use('a11y', [
      [
        A11Y_PROJECT_CAP,
        createWebA11yProjector(
          () => (args.rootSurface ? getControlLabelSurface() : getTriggerSurface()),
          (listener) => subscribeLogicalTriggerSurface(instanceToken, listener)
        ),
      ],
    ])
    .use('expose-event', [[EXPOSE_EVENT_SINK_CAP, createExposeEventSink(el)]])
    .use('focus', [
      [FOCUS_INSTANCE_TOKEN_CAP, instanceToken],
      [FOCUS_PARENT_CAP, getLogicalParent],
      [FOCUS_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
    ]);
  addExposeStateModules(wiring, args);

  return addLogicalModules(wiring, args)
    .use('overlay', () => [
      ...(args.overlayLayerScheduler
        ? [[OVERLAY_LAYER_SCHEDULER_CAP, args.overlayLayerScheduler] as const]
        : []),
    ])
    .build();
}

// Kept by the logical Adapter owner, across replaceable view providers.
export type FocusIntentState = {
  options?: FocusRequestOptions;
  kind?: FocusRequestKind;
};

export function createWebComponentModules<Props extends PropsBaseType>(args: {
  el: HTMLElement;
  /** Explicit Root Surface; el remains the logical boundary and public event sink. */
  rootSurface?: HTMLElement;
  splitSurface?: boolean;
  surfaceProjection: HostSurfaceProjection<HTMLElement>;
  /** Presentation surface may differ from the accessibility/event target in Shadow. */
  feedbackSurfaceProjection?: HostSurfaceProjection<HTMLElement>;
  instanceToken: LogicalInstanceToken;
  router: {
    rootTarget: EventTarget;
    globalTarget: EventTarget;
  };
  rawPropsSource: RawPropsSource<Props>;
  effectsPort: EffectsPort;
  /** Optional V2 visual provider for this physical view; absence retains ordinary style. */
  visualFeedbackSink?: VisualFeedbackSink;
  residentMotion?: WebResidentMotionOptions;
  shader?: WebShaderHostOptions;
  finalStyleSink?: FinalStyleSink;
  materialBindingFactory?: MaterialBindingFactory;
  textControlTarget: WebTextControl | null;
  imageViewTarget: HTMLImageElement | null;
  filePickerTarget?: HTMLInputElement | null;
  nativeLinkTarget?: HTMLAnchorElement | null;
  getMeta: (key: string) => unknown;
  colorSchemeSource?: ColorSchemeInvalidationSource;
  preferenceSource?: PreferenceInvalidationSource;
  styleSupportSource?: StyleSupportInvalidationSource;
  viewportSource?: ViewportInvalidationSource;
  exposeStateWebMode?: {
    allowContinuousAttr?: boolean;
    allowStringVar?: boolean;
  };
  scrollProjection?: ScrollProjectionPreference;
  setExposes: (record: Record<string, unknown>) => void;
  runInCallbackScope: (fn: () => void) => void;
  isViewReady: () => boolean;
  isEntryAcquisitionReady: (target: HTMLElement) => boolean;
  focusIntentState?: FocusIntentState;
  onFocusIntent?: () => void;
  onFocusAcquired?: () => void;
  onFocusPendingReleased?: () => void;
  subscribeTargetReady: (listener: () => void) => () => void;
  subscribeDocumentChange?: (
    listener: (document: Document, phase: 'retire' | 'ready') => void
  ) => () => void;
  retryTargetReady: () => void;
  overlayLayerScheduler?: OverlayLayerScheduler;
  overlayModal?: OverlayModal;
}) {
  const { el, instanceToken, router, rawPropsSource, effectsPort, scrollProjection } = args;

  const getPhysicalTriggerSurface = () =>
    args.rootSurface
      ? resolveWebComponentTriggerSurface(
          el,
          getLogicalTriggerSurfaceRoot(instanceToken),
          args.rootSurface
        )
      : (args.nativeLinkTarget ??
        resolveWebComponentTriggerSurface(el, getLogicalTriggerSurfaceRoot(instanceToken)));
  const getConnectedTriggerSurface = () => {
    const surface = getPhysicalTriggerSurface();
    return surface?.isConnected ? surface : null;
  };
  // A11y must project while the rematerialized host is still behind the reveal
  // barrier; focus remains gated until that host is ready for interaction.
  const request = args.focusIntentState ?? {};
  const getTriggerSurface = () => (args.isViewReady() ? getConnectedTriggerSurface() : null);
  const focusEntryObserver = createWebComponentFocusEntryObserver();
  let radioFocusHistory: ReturnType<typeof observeWebComponentRadioFocus> | null = null;
  const subscribeFocusTarget = (listener: () => void) => {
    const history = observeWebComponentRadioFocus(el);
    const offReady = args.subscribeTargetReady(() => {
      history.rebind();
      listener();
    });
    const offSurface = subscribeFocusSurfaceReady(instanceToken, listener);
    radioFocusHistory = history;
    return () => {
      history.dispose();
      // An old epoch's cleanup owns its captured listener, not a successor's
      // native focus history or entry observation.
      if (radioFocusHistory === history) {
        radioFocusHistory = null;
        focusEntryObserver.stop();
      }
      offReady();
      offSurface();
    };
  };
  const physicalControl = () => args.textControlTarget;
  const physicalImage = () => args.imageViewTarget;
  const getAccessibilitySurface = () => {
    // Slot transport can temporarily detach a declared carrier while its
    // logical owner stays mounted. A11y projection follows the view lifetime,
    // not native focus readiness; retain its target across that transport gap.
    if (args.rootSurface) return getPhysicalTriggerSurface();
    const surface = args.surfaceProjection.getSurfaceTarget();
    return surface === el ? getConnectedTriggerSurface() : surface;
  };
  const getControlLabelSurface = () => {
    if (!args.isViewReady()) return null;
    if (args.rootSurface) return getPhysicalTriggerSurface();
    const surface = args.surfaceProjection.getSurfaceTarget();
    return surface === el ? getPhysicalTriggerSurface() : surface;
  };
  const subscribeControlLabelSurface = (listener: () => void) => {
    const offSurface = args.surfaceProjection.subscribeSurfaceTarget(listener);
    const offReady = args.subscribeTargetReady(() => listener());
    const offTrigger = subscribeFocusSurfaceReady(instanceToken, listener);
    return () => {
      offSurface();
      offReady();
      offTrigger();
    };
  };
  // Canonical instance state belongs to the boundary. A distinct surface gets
  // equivalent selector values, not another state owner or instance identity.
  const presentationSurface =
    args.rootSurface ??
    args.textControlTarget ??
    args.imageViewTarget ??
    args.filePickerTarget ??
    args.nativeLinkTarget ??
    el;
  const portalMount = createWebComponentPortalMount();
  let releasePortalDirection: (() => void) | null = null;

  const getFeedbackSurface = () =>
    (args.feedbackSurfaceProjection ?? args.surfaceProjection).getSurfaceTarget();
  const createSurfaceRebindSink = <
    Frame extends { style: import('@proto.ui/core').StyleHandle; view: number },
    Sink extends {
      commit(frame: Frame): void;
      release(view: number): void;
      diagnostics?: () => readonly string[];
    },
  >(
    create: (surface: HTMLElement) => Sink
  ) => {
    let sink: Sink | null = null;
    let surface: HTMLElement | null = null;
    let view: number | null = null;
    const drop = (nextView: number) => {
      if (!sink || (view !== null && view !== nextView)) return;
      const current = sink;
      sink = surface = view = null;
      current.release(nextView);
    };
    return {
      get: () => sink,
      commit(frame: Frame) {
        if (view !== null && frame.view < view) return;
        const nextSurface = getFeedbackSurface();
        if (!nextSurface) {
          if (sink) drop(view ?? frame.view);
          effectsPort.queueStyle(frame.style);
          effectsPort.requestFlush();
          return;
        }
        if (surface !== nextSurface) {
          if (sink) drop(view ?? frame.view);
          const nextSink = create(nextSurface);
          surface = nextSurface;
          sink = nextSink;
        }
        const activeSink = sink!;
        const prevView = view;
        view = frame.view;
        try {
          activeSink.commit(frame);
        } catch (error) {
          if (sink === activeSink && view === frame.view) view = prevView;
          throw error;
        }
      },
      release: drop,
      diagnostics: () => sink?.diagnostics?.() ?? [],
    };
  };
  const presence = createSurfaceRebindSink<
    import('@proto.ui/module-feedback').PresencePresentationFrame,
    PresencePresentationSink
  >((surface) =>
    createWebPresencePresentationSink(surface, effectsPort, {
      subscribeDocumentChange: args.subscribeDocumentChange,
    })
  );
  const motion = createSurfaceRebindSink<
    import('@proto.ui/module-feedback').ResidentMotionFrame,
    import('@proto.ui/module-feedback').ResidentMotionSink
  >((surface) => createWebResidentMotionSink(surface, effectsPort, args.residentMotion));
  const wiring = createControlWiring(
    args,
    rawPropsSource,
    physicalControl,
    physicalImage,
    getControlLabelSurface,
    subscribeControlLabelSurface
  )
    .use('feedback', [
      ...((!el.shadowRoot || args.splitSurface) &&
      !args.textControlTarget &&
      !args.imageViewTarget &&
      !args.filePickerTarget &&
      !args.nativeLinkTarget
        ? [[OWNED_DECORATION_CAP, true] as const]
        : []),
      [EFFECTS_CAP, effectsPort],
      [
        SHADER_PRESENTATION_SINK_CAP,
        createWebShaderPresentationSink(getFeedbackSurface, effectsPort, args.shader),
      ],
      [ROOT_MOTION_SINK_CAP, createWebRootMotionSink(getFeedbackSurface)],
      [PRESENCE_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
      [
        PRESENCE_PRESENTATION_SINK_CAP,
        {
          commit: presence.commit,
          cancel() {
            presence.get()?.cancel();
          },
          settle(outcome: import('@proto.ui/core').PresentationOutcome) {
            return presence.get()?.settle(outcome) ?? false;
          },
          release: presence.release,
          diagnostics: presence.diagnostics,
        },
      ],
      [
        RESIDENT_MOTION_SINK_CAP,
        {
          diagnostics: motion.diagnostics,
          commit: motion.commit,
          release: motion.release,
        },
      ],
      ...(args.visualFeedbackSink
        ? [[VISUAL_FEEDBACK_SINK_CAP, args.visualFeedbackSink] as const]
        : []),
      ...(args.materialBindingFactory
        ? [[MATERIAL_BINDING_FACTORY_CAP, args.materialBindingFactory] as const]
        : []),
      ...(args.finalStyleSink ? [[FINAL_STYLE_SINK_CAP, args.finalStyleSink] as const] : []),
    ])
    .use('a11y', [
      [
        A11Y_PROJECT_CAP,
        createWebA11yProjector(getAccessibilitySurface, (listener) => {
          const offSurface = args.surfaceProjection.subscribeSurfaceTarget(listener);
          const offTrigger = subscribeLogicalTriggerSurface(instanceToken, listener);
          return () => {
            offSurface();
            offTrigger();
          };
        }),
      ],
    ])
    .use('event', [
      [EVENT_ROOT_TARGET_CAP, () => router.rootTarget],
      [EVENT_GLOBAL_TARGET_CAP, () => router.globalTarget],
      [EVENT_GLOBAL_INPUT_SCOPE_CAP, () => el.ownerDocument],
      [EVENT_CANCEL_DEFAULT_ACTION_CAP, cancelWebEventDefaultAction],
    ])
    .use('expose-event', [[EXPOSE_EVENT_SINK_CAP, createExposeEventSink(el)]])
    .use('focus', [
      [FOCUS_INSTANCE_TOKEN_CAP, instanceToken],
      [FOCUS_PARENT_CAP, getLogicalParent],
      [FOCUS_TARGET_READY_CAP, subscribeFocusTarget],
      [FOCUS_RELEASE_PENDING_CAP, () => args.onFocusPendingReleased?.()],
      [
        FOCUS_SAMPLE_SCOPE_TARGETS_CAP,
        (container: HTMLElement, direction?: 'next' | 'prev') =>
          sampleWebComponentScopeTargets(
            container,
            isNativelyFocusable,
            direction,
            (radio) => radioFocusHistory?.order(radio) ?? 0,
            () => radioFocusHistory?.recent() ?? null
          ),
      ],
      [
        FOCUS_ROOT_TARGET_CAP,
        () => {
          const groupSurface = getLogicalTriggerSurfaceRoot(instanceToken);
          // Native editors remain programmatic targets during unmount callbacks.
          // Native/entry requests retain their independent readiness gates, and
          // a composed trigger may still select another member's carrier.
          return physicalControl() && (!groupSurface || groupSurface === el)
            ? physicalControl()
            : getTriggerSurface();
        },
      ],
      [FOCUS_IS_NATIVELY_FOCUSABLE_CAP, isNativelyFocusable],
      [FOCUS_ORDER_CAP, orderFocusTargetsByDocument],
      [
        FOCUS_SET_FOCUSABLE_CAP,
        (target: HTMLElement, enabled: boolean, options?: { programmatic?: boolean }) => {
          // Explicit focus-target policy owns both tabindex=0 and the
          // programmatic-only tabindex=-1; a previous entry observer must not
          // overwrite it after the target becomes enabled.
          if (options?.programmatic) focusEntryObserver.stop();
          const surface = args.rootSurface
            ? getPhysicalTriggerSurface()
            : (physicalControl() ?? getLogicalTriggerSurfaceRoot(instanceToken));
          projectFocusable(target, enabled && (!surface || surface === target), options);
        },
      ],
      [FOCUS_RESOLVE_ENTRY_TARGET_CAP, resolveFocusEntryTarget],
      [FOCUS_SET_ENTRY_FOCUSABLE_CAP, focusEntryObserver.setEntryFocusable],
      [
        FOCUS_REQUEST_FOCUS_CAP,
        (target: HTMLElement, options: FocusRequestOptions | undefined, kind: FocusRequestKind) => {
          if (request.options !== options || request.kind !== kind) {
            request.options = options;
            request.kind = kind;
            args.onFocusIntent?.();
          }
          if (
            !target.isConnected ||
            (kind === 'native' && !isNativeFocusTargetReady(target)) ||
            (kind === 'entry' && !args.isEntryAcquisitionReady(target))
          )
            return false;
          // 首次定位会暂时隐藏容器。让现有就绪通道在布局后重新选择入口，避免提前聚焦回退容器。
          if (kind === 'entry' && target === el && target.style.visibility === 'hidden') {
            args.retryTargetReady();
            return false;
          }
          target.focus(nativeFocusOptions(options));
          // Native focus scrolling does not reach every custom-element scroll
          // container (observed: a flex custom-element list with overflow-x
          // auto never moves for a focused custom-element member). An explicit
          // nearest reveal is a no-op where native focus already scrolled.
          if (options?.preventScroll !== true)
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const applied = isWebFocusTargetActive(target);
          // Native focus can synchronously issue a newer request. Only the
          // still-current intent owns success or retry-budget accounting.
          if (request.options === options && request.kind === kind) {
            if (applied) args.onFocusAcquired?.();
            else args.retryTargetReady();
          }
          return applied;
        },
      ],
      [FOCUS_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
      [
        FOCUS_BLUR_CAP,
        (target: HTMLElement) => {
          target.blur();
        },
      ],
    ]);
  addExposeStateModules(wiring, args, () =>
    presentationSurface === el ? [] : [presentationSurface]
  );

  // C-HOST-SURFACE-PROJECTION-0001's governed split profile retains whole-root
  // hit testing and portal placement on the boundary; other profiles do not.
  return addLogicalModules(wiring, args, createDomOrderObserver)
    .use('hit-participation', [
      [HOST_ELEMENT_CAP, args.splitSurface ? el : (args.rootSurface ?? el)],
      [HIT_PARTICIPATION_HOST_BRIDGE_CAP, createWebHitParticipationHostBridge()],
    ])
    .use('boundary', [
      [HOST_ELEMENT_CAP, args.rootSurface ?? el],
      [BOUNDARY_HOST_BRIDGE_CAP, createWebBoundaryHostBridge()],
    ])
    .use('positioning', [
      [ANCHORED_POSITION_HOST_CAP, createFloatingUiAnchoredPositionHost()],
      [CONTEXT_MENU_INPUT_HOST_CAP, createWebContextMenuInputHost()],
      [CONTEXT_MENU_INPUT_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
      [AVAILABLE_SPACE_HOST_CAP, createWebAvailableSpaceHost()],
    ])
    .use('axis-input', [
      [AXIS_INPUT_HOST_CAP, createWebAxisInputHost()],
      [AXIS_INPUT_RUN_IN_CALLBACK_CAP, args.runInCallbackScope],
    ])
    .use('scroll', [
      [
        SCROLL_SURFACE_HOST_CAP,
        createBoundWebScrollSurfaceHost({
          boundary: el,
          getTarget: () =>
            (args.feedbackSurfaceProjection ?? args.surfaceProjection).getSurfaceTarget(),
          isReady: args.isViewReady,
          subscribeTarget: (listener) =>
            subscribeScrollTarget(
              (fn) =>
                (args.feedbackSurfaceProjection ?? args.surfaceProjection).subscribeSurfaceTarget(
                  fn
                ),
              args.subscribeTargetReady,
              listener
            ),
          subscribeDocumentChange: args.subscribeDocumentChange,
          moveGestureHost: createWebMoveGestureHost(),
          preference: scrollProjection,
        }),
      ],
    ])
    .use('overlay', () => [
      [HOST_ELEMENT_CAP, args.splitSurface ? el : (args.rootSurface ?? el)],
      [
        OVERLAY_GLOBAL_MOUNT_CAP,
        {
          mount(target: HTMLElement) {
            if (args.rootSurface && args.rootSurface !== el && !args.splitSurface)
              throw new TypeError(
                '[RootSurface] An inner WC portal requires the governed Shadow split profile to preserve caller projection.'
              );
            if (
              !releasePortalDirection &&
              target.parentNode &&
              target.parentNode !== target.ownerDocument.body
            ) {
              const origin = target.parentNode;
              releasePortalDirection = retainWebPortalDirection(
                target,
                () => getWebComponentPortalOrigin(target)?.parentNode ?? origin
              );
            }
            try {
              portalMount.mount(target);
              if (releasePortalDirection && !isWebComponentPortaled(target)) {
                const release = releasePortalDirection;
                releasePortalDirection = null;
                release();
              }
            } catch (error) {
              const release = releasePortalDirection;
              releasePortalDirection = null;
              release?.();
              throw error;
            }
          },
          unmount(target: HTMLElement) {
            const release = releasePortalDirection;
            releasePortalDirection = null;
            try {
              release?.();
            } finally {
              portalMount.unmount(target);
            }
          },
        },
      ],
      [OVERLAY_MODAL_CAP, args.overlayModal ?? createWebOverlayModal(el.ownerDocument)],
      ...(args.overlayLayerScheduler
        ? [[OVERLAY_LAYER_SCHEDULER_CAP, args.overlayLayerScheduler] as const]
        : []),
    ])
    .build();
}
