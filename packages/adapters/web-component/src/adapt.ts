import {
  installRootSurfaceLayoutRule,
  retainRootSurfaceLayoutRule,
} from '@proto.ui/module-feedback/web/host-display';
import {
  resolveAdapterAuthoringPrototype,
  resolveRuntimeRootSurface,
  type AdapterAuthoringOptions,
  type WebShaderHostOptions,
} from '@proto.ui/adapter-base';
import {
  claimWebComponentOwnedRelocation,
  isWebComponentOwnedRelocating,
} from './owned-relocation';
import type { EventPort } from '@proto.ui/module-event';
import type { WebResidentMotionOptions } from '@proto.ui/adapter-base';
import {
  NATIVE_LINK_DECLARATION,
  resolveWebNativeLinkLocalName,
} from '@proto.ui/module-native-link';
import type { EffectsPort } from '@proto.ui/core';
import {
  createRootStyleEffect,
  readRootStyleEntries,
  type RootStyleEntry,
} from '@proto.ui/core/internal';
import type { FinalStyleSink } from '@proto.ui/module-feedback/internal/final-style-sink';
import {
  createDeferredViewVisualSink,
  type VisualFeedbackFrame,
  type VisualFeedbackSink,
} from '@proto.ui/module-feedback';
import {
  getModuleDeclaration,
  type Prototype,
  type ScrollProjectionPreference,
} from '@proto.ui/core';
import { PropsBaseType } from '@proto.ui/types';

import type { AnatomyPort } from '@proto.ui/module-anatomy';
import { type RawPropsSource } from '@proto.ui/module-props';

import {
  createHostWiring,
  createHostSurfaceProjection,
  createEventGate,
  createRebindableEventTarget,
  createScopedExposesReader,
  createWebProtoEventRouter,
  createViewEpochOwner,
  resolveOverlayLayerScheduler,
  scheduleAfterWebLayout,
  type HostSurfaceProjection,
  type LogicalInstanceToken,
  type ProtoAdapterProps,
} from '@proto.ui/adapter-base';
import {
  createZIndexOverlayLayerScheduler,
  type OverlayLayerScheduler,
  type OverlayZIndexLayerSchedulerOptions,
} from '@proto.ui/module-overlay';
import {
  FILE_PICKER_DECLARATION,
  resolveWebFilePickerLocalName,
  resolveWebTextControlLocalName,
  TEXT_CONTROL_DECLARATION,
  type WebTextControl,
} from '@proto.ui/module-text-control';
import { IMAGE_VIEW_DECLARATION, resolveWebImageLocalName } from '@proto.ui/module-image-view';

import {
  bindController,
  bindElementSurfaceProjection,
  getElementProps,
  getElementAssociations,
  setElementProps,
  unbindController,
} from './props';
import { createOwnedVisualSurface, isOwnedVisualNode } from './visual-surface';
import { SlotProjector } from './slot-projector';
import { createShadowInnerSurface } from './shadow-inner-surface';
import { createOwnedTwTokenApplier } from './feedback-style';
import { createNativeTextLayoutApplier } from './native-text-layout';
import { installDebugHooks, removeDebugHooks } from './debug/hooks';
import {
  installDefaultHostDisplay,
  PUI_VIEW_DETACHED_ATTR,
  type HostDisplayController,
} from './host-display';
import { createDefaultWebMetaGetter as createDefaultMetaGetter } from '@proto.ui/adapter-base';
import {
  createLogicalInstance,
  bindLogicalParent,
  bindLogicalEventTarget,
  resolveLogicalTriggerEventRouteForTarget,
  isLogicalEventRouteCandidate,
  getLogicalParent,
  getLogicalRoot,
  setProtoParent,
  registerNativeFocusReadiness,
  isFocusTargetOwnerReady,
  subscribeFocusTargetOwnerReady,
  markProtoInstance,
  unbindProtoInstance,
  unbindLogicalEventTarget,
} from './platform/instance-tree';
import { createWebEffectsPort } from './runtime/effects-port';
import { observeWebComponentPendingFocus } from './runtime/focus-observation';
import { getExperimentalVisualConsumer } from './runtime/experimental-visual-consumer';
import {
  OWNED_MATERIAL_ID,
  createOwnedMaterialBinding,
} from '@proto.ui/module-feedback/internal/owned-slot';
import { createOpaqueMaterialVisualSink } from './material/owned-texture-sink';

import { createShadowTextControlSurface } from './shadow-text-control-surface';
import {
  createRebindableWebOverlayModal,
  createWebComponentModules,
  createWebComponentOwnerModules,
  type FocusIntentState,
} from './runtime/modules';
import { completeCleanup, createWebComponentHostSession } from './runtime/session';
import { createShadowOwnerShell } from './shadow-owner-shell';
import { normalizeShadowProfile, type WebComponentShadowSplitOptions } from './shadow-profile';
import { createShadowSplitResources, type ShadowSplitResources } from './shadow-split-resources';
import { captureShadowPercentageSource } from './shadow-percentage-source';
import type { ExposeStatePort } from '@proto.ui/module-expose-state';
import type { ExposeStateWebPort } from '@proto.ui/module-expose-state-web';
import {
  createShadowSplitEffectsPort,
  hasVerifiedShadowSplitBaseRecipe,
} from './shadow-split-effects';
import { createPortalConcealBarrier } from './portal-conceal';
import {
  refreshWebComponentPortalProjection,
  abandonWebComponentPortalProjection,
  adoptWebComponentPortalProjections,
  isWebComponentPortaled,
  beginWebComponentPortalViewAcquisition,
  registerWebComponentPortalColorScheme,
} from './portal-mount';
import { createRebindableColorSchemeSource } from './color-scheme-source';
import { createRebindableWebKeyedMetaSources } from './keyed-meta-sources';
import type { WebComponentAdapterConstructor } from './types';
import type {
  RuntimeCheckpoint,
  RuntimeController,
  RuntimeLifecycleEvent,
} from '@proto.ui/runtime';

export { __WC_DEBUG_SYS } from './debug/hooks';
export type { ShadowStyleArtifactV1 } from './shadow-style-artifact';
export type { ShadowColorSchemeSource } from './shadow-color-scheme-environment';
export type { WebComponentShadowSplitOptions } from './shadow-profile';
export type {
  WebComponentAdapterConstructor,
  WebComponentAdapterHandle,
  WebComponentAdapterElement,
} from './types';

function assertKebabCase(tag: string) {
  if (!tag.includes('-') || tag.toLowerCase() !== tag) {
    throw new Error(`custom-element:name:${tag}`);
  }
}

export interface WebComponentAdapterOptions<Props extends PropsBaseType = PropsBaseType> {
  /** Bind raw 0.4 prototypes and their children. Explicit bindAuthoring hosts take precedence. */
  authoring?: AdapterAuthoringOptions;
  residentMotion?: WebResidentMotionOptions;
  shader?: WebShaderHostOptions;
  /** Draft V2 host provider; one fresh sink per physical view. */
  createVisualSink?: (host: HTMLElement, effects: EffectsPort) => VisualFeedbackSink | null;
  shadow?: boolean | WebComponentShadowSplitOptions;
  register?: boolean;
  registerAs?: string;
  getProps?: (el: HTMLElement) => Partial<Props> | null | undefined;
  schedule?: (task: () => void) => void;
  getMeta?: (key: string) => unknown;
  diagnostics?: {
    onLifecycleEvent?: (event: RuntimeLifecycleEvent) => void;
    /** @deprecated Use onLifecycleEvent. */
    onLifecycleCheckpoint?: (cp: RuntimeCheckpoint) => void;
  };
  exposeStateWebMode?: {
    allowContinuousAttr?: boolean;
    allowStringVar?: boolean;
  };
  scrollProjection?: ScrollProjectionPreference;
  overlayLayer?:
    | (OverlayZIndexLayerSchedulerOptions & {
        scheduler?: OverlayLayerScheduler;
      })
    | undefined;
}

const SHARED_OVERLAY_LAYER_SCHEDULER = createZIndexOverlayLayerScheduler();
const NOTIFY_FOCUS_TARGET_READY = Symbol('proto-ui.notify-focus-target-ready');

export function AdaptToWebComponent<TProto extends Prototype<any, any>>(
  proto: TProto,
  opt: WebComponentAdapterOptions<ProtoAdapterProps<TProto>> = {}
): WebComponentAdapterConstructor<TProto> {
  const tagName = opt.registerAs ?? proto.name;
  assertKebabCase(tagName);
  const config = elementConfig(proto, opt, tagName);
  const ElementClass = createElementClass(config);
  if ((opt.register ?? true) && !customElements.get(tagName))
    customElements.define(tagName, ElementClass);
  return ElementClass as unknown as WebComponentAdapterConstructor<TProto>;
}

function elementConfig<TProto extends Prototype<any, any>>(
  proto: TProto,
  opt: WebComponentAdapterOptions<ProtoAdapterProps<TProto>>,
  tagName: string
) {
  type Props = ProtoAdapterProps<TProto>;
  const runtimeProto = resolveAdapterAuthoringPrototype(proto, 'web-components', opt.authoring);
  const textControl = getModuleDeclaration(proto, TEXT_CONTROL_DECLARATION)?.config;
  const imageView = getModuleDeclaration(proto, IMAGE_VIEW_DECLARATION)?.config;
  const filePicker = getModuleDeclaration(proto, FILE_PICKER_DECLARATION)?.config;
  const nativeLink = getModuleDeclaration(proto, NATIVE_LINK_DECLARATION)?.config;

  const nativeTag = textControl
    ? resolveWebTextControlLocalName(textControl)
    : imageView
      ? resolveWebImageLocalName()
      : filePicker
        ? resolveWebFilePickerLocalName(filePicker)
        : nativeLink
          ? resolveWebNativeLinkLocalName()
          : undefined;
  const authoredRootSurface = resolveRuntimeRootSurface(runtimeProto, 'web-components', {
    nativeTag,
  });
  const profile = normalizeShadowProfile(opt.shadow);
  const split = typeof profile === 'object' ? profile : null;
  const shadow = profile !== false;
  // An explicitly selected governed split profile refines host ownership to its
  // inner carrier. This is a target-profile decision, never template inference.
  const rootSurface =
    authoredRootSurface?.customElementIsSurface && split
      ? resolveRuntimeRootSurface(
          {
            rootSurface: { ...authoredRootSurface.contract, resolution: { kind: 'materialized' } },
          },
          'web-components',
          { nativeTag }
        )
      : authoredRootSurface;
  if (split && nativeLink) throw new Error('shadow-split:native-link unsupported');
  if (split && imageView) {
    throw new Error('shadow-split:image-view');
  }
  if (split && filePicker) {
    throw new Error('shadow-split:file-picker');
  }
  if (
    split &&
    textControl &&
    !hasVerifiedShadowSplitBaseRecipe(split.styleArtifact, 'native-text', 'l1')
  ) {
    throw new Error('shadow-split:native-text-recipe');
  }
  const getProps = opt.getProps ?? (() => ({}) as Partial<Props>);
  const schedule = opt.schedule ?? ((task) => queueMicrotask(task));
  const exposeStateWebMode = opt.exposeStateWebMode;
  const scrollProjection = opt.scrollProjection;

  const overlayLayerScheduler = resolveOverlayLayerScheduler(
    opt.overlayLayer,
    createZIndexOverlayLayerScheduler,
    SHARED_OVERLAY_LAYER_SCHEDULER
  );

  return {
    proto,
    runtimeProto,
    rootSurface,
    opt,
    tagName,
    textControl,
    imageView,
    filePicker,
    nativeLink,
    split,
    shadow,
    getProps,
    schedule,
    exposeStateWebMode,
    scrollProjection,
    overlayLayerScheduler,
  };
}

type ElementConfig<T extends Prototype<any, any>> = ReturnType<typeof elementConfig<T>>;

// Register one private element type. Per-instance configuration keeps the global
// custom element registry from retaining task bindings or reserving public child names.
let ChildElement: (new (config: ElementConfig<Prototype>) => HTMLElement) | undefined;
function createAuthoredChild(proto: Prototype, opt: WebComponentAdapterOptions<any>) {
  if (!ChildElement) {
    let suffix = 0;
    while (customElements.get(`pui-authored-child-${suffix}`)) suffix++;
    const Child = createElementClass<Prototype>();
    customElements.define(`pui-authored-child-${suffix}`, Child);
    ChildElement = Child;
  }
  const { register: _register, registerAs: _name, getProps: _getProps, ...shared } = opt;
  return new ChildElement(elementConfig(proto, shared, proto.name));
}

function createElementClass<TProto extends Prototype<any, any>>(
  rootConfig?: ElementConfig<TProto>
) {
  type Props = ProtoAdapterProps<TProto>;
  const MAX_FOCUS_TARGET_RETRIES = 3;
  class ProtoElement extends HTMLElement {
    private readonly _config: ElementConfig<TProto>;
    private _mountedOnce = false;
    private _runtimeGeneration = 0;
    private _instanceToken: LogicalInstanceToken;
    private _logicalAncestry: LogicalInstanceToken[] = [];
    private _invokeUnmounted: (() => void | Promise<void>) | null = null;
    private _terminalDisposing = false;
    private _terminalReconnectRequested = false;
    private _pendingViewCleanup: (() => void) | null = null;
    private _releaseOwnerResources: (() => void) | null = null;
    private _terminalCleanupComplete = false;
    private _disconnectVersion = 0;
    private _withdrawViewOperations: (() => void) | null = null;
    private _pendingOwnedTokens: string[] | null = null;
    private _controller: RuntimeController | null = null;
    private _anatomyPort: AnatomyPort | null = null;
    private _focusTargetReadyListeners = new Set<() => void>();
    private _documentChangeListeners = new Set<
      (document: Document, phase: 'retire' | 'ready') => void
    >();
    private _pendingPresentationDocument: Document | null = null;
    private _presentationDocument = this.ownerDocument;
    private _focusTargetRetryScheduled = false;
    private _focusTargetRetryCount = 0;
    private _focusIntentState: FocusIntentState = {};
    private _defaultMetaGetter: ReturnType<typeof createDefaultMetaGetter> | undefined;
    private readonly _getMeta: (key: string) => unknown;
    private _defaultKeyedMetaSources:
      | ReturnType<typeof createRebindableWebKeyedMetaSources>
      | undefined;
    private _defaultColorSchemeSource:
      | ReturnType<typeof createRebindableColorSchemeSource>
      | undefined;
    private _globalEventTarget = createRebindableEventTarget();
    private _overlayModal: ReturnType<typeof createRebindableWebOverlayModal>;

    private _root: Element | ShadowRoot;
    private _explicitSurface: HTMLElement | null = null;
    private _splitResources: ShadowSplitResources | null = null;
    private _failedCallerSlot: HTMLSlotElement | null = null;
    private _callerProjectionRestoredFor: LogicalInstanceToken | null = null;
    private _portalConceal = createPortalConcealBarrier(this);
    private _slotProjector: SlotProjector | null = null;
    private _hostDisplay: HostDisplayController | null = null;
    private _textControlTarget: WebTextControl | null = null;
    private _imageViewTarget: HTMLImageElement | null = null;
    private _filePickerTarget: HTMLInputElement | null = null;
    private _nativeLinkTarget: HTMLAnchorElement | null = null;
    private _surfaceProjection: HostSurfaceProjection<HTMLElement>;
    private readonly _a11yProjection: HostSurfaceProjection<HTMLElement>;

    private _applier: ReturnType<typeof createOwnedTwTokenApplier> | null = null;
    private _exposes: Record<string, unknown> = {};

    constructor(childConfig?: ElementConfig<TProto>) {
      super();
      const config = rootConfig ?? childConfig;
      if (!config) throw new TypeError('[WC Adapter] missing child configuration');
      this._config = config;
      const {
        proto,
        shadow,
        textControl,
        imageView,
        filePicker,
        nativeLink,
        opt,
        split,
        rootSurface,
      } = config;
      this._defaultMetaGetter = opt.getMeta
        ? undefined
        : createDefaultMetaGetter(this.ownerDocument);
      this._getMeta = opt.getMeta ?? ((key: string) => this._defaultMetaGetter!(key));
      this._defaultColorSchemeSource =
        split || opt.getMeta
          ? undefined
          : createRebindableColorSchemeSource(this._getMeta, this.ownerDocument);
      this._globalEventTarget.setTarget(this.ownerDocument.defaultView);
      this._overlayModal = createRebindableWebOverlayModal(this.ownerDocument);
      this._root = shadow
        ? this.attachShadow({
            mode: 'open',
            // Native/isolated-world focus on the shell cannot call our JS
            // forwarding override. Delegate to the selected inner Root without
            // adding a second focus stop or moving its event ownership.
            delegatesFocus: Boolean(rootSurface && !rootSurface.customElementIsSurface),
          })
        : this;
      if ([textControl, imageView, filePicker, nativeLink].filter(Boolean).length > 1) {
        throw new Error('WC:text/image/file-picker/native-link conflict');
      }
      if (textControl) {
        this._textControlTarget = this.ownerDocument.createElement(
          resolveWebTextControlLocalName(textControl)
        );
        this._textControlTarget.setAttribute('part', 'control');
      }
      if (imageView) {
        this._imageViewTarget = this.ownerDocument.createElement(resolveWebImageLocalName());
        this._imageViewTarget.setAttribute('part', 'image');
      }
      if (filePicker) {
        this._filePickerTarget = this.ownerDocument.createElement(
          resolveWebFilePickerLocalName(filePicker)
        );
        this._filePickerTarget.type = 'file';
        this._filePickerTarget.setAttribute('part', 'control');
      }
      if (nativeLink) {
        this._nativeLinkTarget = this.ownerDocument.createElement(resolveWebNativeLinkLocalName());
        this._nativeLinkTarget.setAttribute('part', 'link');
      }
      if (rootSurface && !rootSurface.customElementIsSurface && !split) {
        this._explicitSurface =
          this._textControlTarget ??
          this._imageViewTarget ??
          this._filePickerTarget ??
          this._nativeLinkTarget ??
          this.ownerDocument.createElement(rootSurface.tag);
        this._explicitSurface.setAttribute('part', 'surface');
      }
      this._surfaceProjection = createHostSurfaceProjection<HTMLElement>(
        this,
        split
          ? null
          : (this._explicitSurface ??
              this._textControlTarget ??
              this._imageViewTarget ??
              this._filePickerTarget ??
              this._nativeLinkTarget ??
              this)
      );
      // C-HOST-SURFACE-PROJECTION-0001-D: an ordinary split surface only
      // paints. Native controls retain Main's live physical a11y projection;
      // other controls retain their logical trigger/boundary target.
      this._a11yProjection =
        !rootSurface && split && !textControl && !imageView && !filePicker && !nativeLink
          ? createHostSurfaceProjection<HTMLElement>(this)
          : this._surfaceProjection;
      bindElementSurfaceProjection(this, this._surfaceProjection, rootSurface?.display);
      this._instanceToken = createLogicalInstance(proto as Prototype<any>);
      markProtoInstance(this, proto as Prototype<any>, this._instanceToken);
    }

    override focus(options?: FocusOptions): void {
      const target = this._config.rootSurface
        ? this._surfaceProjection.getSurfaceTarget()
        : (this._nativeLinkTarget ?? this._textControlTarget ?? this._filePickerTarget);
      if (target && target !== this) target.focus(options);
      else super.focus(options);
    }

    override blur(): void {
      const target = this._config.rootSurface
        ? this._surfaceProjection.getSurfaceTarget()
        : (this._nativeLinkTarget ?? this._textControlTarget ?? this._filePickerTarget);
      if (target && target !== this) target.blur();
      else super.blur();
    }

    static get observedAttributes() {
      return ['instance-associations', 'control-label-ref'];
    }

    attributeChangedCallback(name: string, _previous: string | null, next: string | null) {
      if (next !== null)
        throw new TypeError(
          `[Web Component] ${name} has no instance-association attribute lowering; use setElementAssociations`
        );
    }

    adoptedCallback(_oldDocument?: Document, newDocument: Document = this.ownerDocument) {
      if (this._presentationDocument !== newDocument) {
        this._presentationDocument = newDocument;
        this._pendingPresentationDocument = newDocument;
        this._notifyPresentationDocument(newDocument, 'retire');
      }
      try {
        this._portalConceal.cancel();
        if (!this._config.opt.getMeta)
          this._defaultMetaGetter = createDefaultMetaGetter(newDocument);
        // Adoption detaches the host from its old physical tree before the
        // destination can connect it. Drop that stale logical edge here; a
        // subsequent connection will bind the destination parent. Same-document
        // portal moves deliberately retain their projected logical ownership.
        bindLogicalParent(this._instanceToken, null);
        adoptWebComponentPortalProjections(this, newDocument);
        this._defaultKeyedMetaSources?.adoptDocument(newDocument);
        this._defaultColorSchemeSource?.adoptDocument(newDocument);
        this._globalEventTarget.setTarget(newDocument.defaultView);
        this._overlayModal.adoptDocument(newDocument);
        this._splitResources?.environment.adoptDocument(newDocument);
        this._hostDisplay?.sync();
        this._controller?.update();
        this[NOTIFY_FOCUS_TARGET_READY]();
      } finally {
        if (this._pendingPresentationDocument === newDocument) {
          this._pendingPresentationDocument = null;
          this._notifyPresentationDocument(newDocument, 'ready');
        }
      }
    }

    private _notifyPresentationDocument(document: Document, phase: 'retire' | 'ready') {
      for (const listener of Array.from(this._documentChangeListeners)) {
        if (this._terminalDisposing || this._presentationDocument !== document) break;
        if (!this._documentChangeListeners.has(listener)) continue;
        // A presentation observer cannot take over the Adapter's adoption lifecycle.
        try {
          listener(document, phase);
        } catch {
          /* Per-sink guards still validate document identity. */
        }
      }
    }

    connectedCallback() {
      const { textControl, imageView, filePicker, nativeLink } = this._config;
      const relocation = claimWebComponentOwnedRelocation(this);
      const owner = this._instanceToken;
      // A queued connect reaction can run after an ancestor's reaction has
      // detached this element. Do not publish a false owner/topology change
      // or request a terminal reconnect; a real later connection retries.
      if (!this.isConnected) return;
      // A rejected/second reconnect claim is a withdrawal disposition even
      // when custom-element reactions observe the restored destination path.
      // Do not let path restoration or transport finally revive the old token.
      if (this._mountedOnce && !relocation) this._withdrawViewOperations?.();
      if (this._terminalDisposing) {
        this._terminalReconnectRequested = true;
        return;
      }
      if (this.hasAttribute('instance-associations') || this.hasAttribute('control-label-ref')) {
        throw new TypeError(
          '[Web Component] instance-association attributes have no lowering; use setElementAssociations'
        );
      }
      const initializing = !this._mountedOnce;
      try {
        this._connectOwner(() => this._instanceToken === owner && !!relocation?.());
      } catch (error) {
        // Preserve the synchronous failure; the guarded terminal transaction
        // also owns partial activation and callback reentry for every profile.
        if (initializing) {
          const callerProjectionRestored =
            this._callerProjectionRestoredFor === this._instanceToken;
          void this.retireOwner().catch(() => {});
          if (
            callerProjectionRestored &&
            !textControl &&
            !imageView &&
            !filePicker &&
            !nativeLink &&
            !this._mountedOnce
          ) {
            // The failed owner is retired, but its ShadowRoot cannot be removed.
            // Keep ordinary caller content in the flattened tree without retaining
            // any failed view, styles or capabilities. This slot belongs to the
            // element shell and is withdrawn before the next owner is acquired.
            const slot = this.ownerDocument.createElement('slot');
            this._failedCallerSlot?.remove();
            this._root.appendChild(slot);
            this._failedCallerSlot = slot;
          }
        }
        throw error;
      }
    }

    private _releaseSplitResources(resources = this._splitResources) {
      if (this._splitResources !== resources) return;
      this._splitResources = null;
      if (!resources) return;
      completeCleanup([
        () => this._surfaceProjection.setSurfaceTarget(null),
        () => resources.dispose(),
      ]);
    }

    private _captureLogicalAncestry(): LogicalInstanceToken[] {
      const ancestry: LogicalInstanceToken[] = [];
      let parent = getLogicalParent(this._instanceToken);
      while (parent) {
        ancestry.push(parent);
        parent = getLogicalParent(parent);
      }
      return ancestry;
    }

    private _connectOwner(relocationIsCurrent: () => boolean) {
      const {
        proto,
        runtimeProto,
        rootSurface,
        opt,
        tagName,
        shadow,
        split,
        textControl,
        schedule,
        getProps,
        exposeStateWebMode,
        scrollProjection,
        overlayLayerScheduler,
      } = this._config;
      this._globalEventTarget.setTarget(this.ownerDocument.defaultView);
      if (this._mountedOnce) {
        const previousParent = getLogicalParent(this._instanceToken);
        const previousRoot = previousParent ? getLogicalRoot(previousParent) : null;
        try {
          if (!isWebComponentPortaled(this))
            setProtoParent(this, null, { retainMatchingPhysicalParent: true });
          markProtoInstance(
            this,
            proto as Prototype<any>,
            this._instanceToken,
            !isWebComponentPortaled(this)
          );
          this._anatomyPort?.syncStructure();
        } catch (error) {
          try {
            setProtoParent(this, previousRoot);
            this._anatomyPort?.syncStructure();
          } catch (rollbackError) {
            throw new AggregateError([error, rollbackError]);
          }
          throw error;
        }
        if (this._pendingOwnedTokens?.length) {
          this._applier?.apply(this._pendingOwnedTokens);
        }
        this._hostDisplay?.sync();
        this._pendingOwnedTokens = null;
        // A retained child can keep its immediate owner while that owner moves
        // between context providers. Owned projection is only a no-op when the
        // complete logical ancestry is unchanged, not just its first parent.
        const ancestry = this._captureLogicalAncestry();
        const ancestryChanged =
          ancestry.length !== this._logicalAncestry.length ||
          ancestry.some((parent, index) => parent !== this._logicalAncestry[index]);
        this._logicalAncestry = ancestry;
        if (!relocationIsCurrent() || ancestryChanged) this._controller?.update();
        const token = this._instanceToken;
        schedule(() => {
          if (this._instanceToken === token && !this._terminalDisposing)
            this[NOTIFY_FOCUS_TARGET_READY]();
        });
        return;
      }
      this._terminalCleanupComplete = false;
      this._failedCallerSlot?.remove();
      this._failedCallerSlot = null;
      this._callerProjectionRestoredFor = null;
      this._focusIntentState = {};
      this._focusTargetRetryCount = 0;
      if (this._runtimeGeneration > 0) {
        bindLogicalParent(this._instanceToken, null);
        this._instanceToken = createLogicalInstance(proto as Prototype<any>);
      }
      const instanceToken = this._instanceToken;
      // Claim this owner before marker publication can synchronously reenter.
      this._runtimeGeneration += 1;
      this._mountedOnce = true;
      const thisEl = this;
      const thisRoot = this._root;
      if (this._explicitSurface && this._explicitSurface.parentNode !== thisRoot)
        thisRoot.appendChild(this._explicitSurface);
      const nativeLinkTarget = this._nativeLinkTarget;
      let nativeLinkProjectionObserver: MutationObserver | null = null;
      const owner = createViewEpochOwner<Props>({ prototypeName: tagName });
      this._withdrawViewOperations = () => owner.withdrawViewOperations();
      let splitResources: ShadowSplitResources | null = null;
      let defaultKeyedMetaSources = this._defaultKeyedMetaSources;
      const propsObservers = new Set<MutationObserver>();
      let runFocusCallbackScope: ((fn: () => void) => void) | null = null;
      const scopedExposesReader = createScopedExposesReader(() => runFocusCallbackScope);
      let releaseCurrentView: (() => void) | null = null;
      let releasePortalColorScheme: (() => void) | null = null;
      let releaseRootLayout: (() => void) | null = null;
      let ownerResourcesReleased = false;
      const isOwnerActive = () => !ownerResourcesReleased && !this._terminalDisposing;
      let focusIngressReady = false;
      let currentEventGate: ReturnType<typeof createEventGate> | null = null;
      let currentRouter: ReturnType<typeof createWebProtoEventRouter> | null = null;
      const pendingFocus = observeWebComponentPendingFocus({
        host: thisEl,
        getTarget: () =>
          rootSurface
            ? this._surfaceProjection.getSurfaceTarget()
            : (this._textControlTarget ?? nativeLinkTarget ?? thisEl),
        isObserving: () => !!currentRouter && currentEventGate?.isEnabled() === true,
        isReady: () =>
          isOwnerActive() &&
          this._instanceToken === instanceToken &&
          focusIngressReady &&
          currentEventGate?.isEnabled() === true &&
          thisEl.isConnected &&
          !thisEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
        report: (target) => {
          // Adapter-private physical observation, not a second public DOM event.
          const sample = new FocusEvent('focus');
          Object.defineProperty(sample, 'target', { value: target });
          currentRouter?.dispatchHostRootEvent('focus', sample);
        },
      });
      // Sample before readiness can replay another owner's retained focus intent.
      this._focusTargetReadyListeners.add(pendingFocus.sample);

      const releaseOwnerResources = () => {
        if (ownerResourcesReleased) return;
        ownerResourcesReleased = true;
        this._documentChangeListeners.clear();
        this._pendingPresentationDocument = null;
        completeCleanup([
          pendingFocus.dispose,
          () => {
            releasePortalColorScheme?.();
            releasePortalColorScheme = null;
          },
          () => {
            const cleanup = releaseCurrentView;
            releaseCurrentView = null;
            if (this._pendingViewCleanup === cleanup) this._pendingViewCleanup = null;
            cleanup?.();
          },
          () => {
            nativeLinkProjectionObserver?.disconnect();
            nativeLinkProjectionObserver = null;
          },
          () => {
            for (const observer of propsObservers) observer.disconnect();
            propsObservers.clear();
          },
          () => {
            const source = defaultKeyedMetaSources;
            defaultKeyedMetaSources = undefined;
            if (this._defaultKeyedMetaSources === source) this._defaultKeyedMetaSources = undefined;
            source?.dispose();
          },
          () => {
            const applier = this._applier;
            this._applier = null;
            applier?.clear();
          },
          () => {
            const display = this._hostDisplay;
            this._hostDisplay = null;
            display?.disconnect();
          },
          () => this._releaseSplitResources(splitResources),
          () => {
            const release = releaseRootLayout;
            releaseRootLayout = null;
            release?.();
          },
          () => {
            scopedExposesReader.invalidate();
            runFocusCallbackScope = null;
            this._anatomyPort = null;
            this._exposes = {};
            this._focusTargetReadyListeners.clear();
          },
          () => unbindController(this),
          () => removeDebugHooks(this),
        ]);
      };
      this._releaseOwnerResources = releaseOwnerResources;
      this._invokeUnmounted = () => owner.dispose();
      // Retain acquired owner cleanup before marker/source publication can
      // reenter or fail; guarded retirement still owns reconnects.
      markProtoInstance(this, proto as Prototype<any>, instanceToken);
      this._logicalAncestry = this._captureLogicalAncestry();
      const transferNativeLinkChildren = () => {
        if (!nativeLinkTarget || shadow) return;
        for (const node of Array.from(thisEl.childNodes)) {
          if (node !== nativeLinkTarget && !isOwnedVisualNode(thisEl, node))
            nativeLinkTarget.appendChild(node);
        }
      };
      const mountNativeLink = () => {
        if (!nativeLinkTarget || nativeLinkTarget.parentNode === thisRoot) return;
        transferNativeLinkChildren();
        thisRoot.appendChild(nativeLinkTarget);
        if (!shadow) {
          nativeLinkProjectionObserver = new MutationObserver(transferNativeLinkChildren);
          nativeLinkProjectionObserver.observe(thisEl, { childList: true });
        }
      };
      mountNativeLink();
      thisEl.setAttribute('data-pui-root', '');
      if (split) {
        splitResources = this._splitResources = createShadowSplitResources({
          host: thisEl,
          shell: createShadowOwnerShell(thisRoot as ShadowRoot),
          artifact: split.styleArtifact,
          colorSchemeSource: split.colorSchemeSource,
          baseGetMeta: this._getMeta,
          factories: this._textControlTarget
            ? {
                createSurface: (shell) =>
                  createShadowTextControlSurface(shell, this._textControlTarget!),
              }
            : rootSurface
              ? { createSurface: (shell) => createShadowInnerSurface(shell, rootSurface.tag) }
              : undefined,
        });
        this._splitResources.surface.element.setAttribute(
          'part',
          rootSurface ? 'surface' : textControl ? 'control surface' : 'surface'
        );
        this._surfaceProjection.setSurfaceTarget(this._splitResources.surface.element);
      }
      splitResources = this._splitResources;
      const explicitCarrier = rootSurface
        ? (this._surfaceProjection.getSurfaceTarget() ?? thisEl)
        : undefined;
      if (rootSurface && explicitCarrier) {
        explicitCarrier.setAttribute('data-pui-root-layout', rootSurface.display);
        if (shadow && !rootSurface.customElementIsSurface) {
          releaseRootLayout = retainRootSurfaceLayoutRule(thisRoot as ShadowRoot);
        } else installRootSurfaceLayoutRule(thisEl.ownerDocument);
        if (explicitCarrier !== thisEl && !split) thisEl.style.display = 'contents';
      }
      const ownerGetMeta = splitResources?.getMeta ?? this._getMeta;
      defaultKeyedMetaSources = opt.getMeta
        ? undefined
        : createRebindableWebKeyedMetaSources(ownerGetMeta, this.ownerDocument);
      this._defaultKeyedMetaSources = defaultKeyedMetaSources;
      const preferenceSource = defaultKeyedMetaSources?.preferenceSource;
      const styleSupportSource = defaultKeyedMetaSources?.styleSupportSource;
      const viewportSource = defaultKeyedMetaSources?.viewportSource;
      // Split reserves colorScheme for its retained environment, not the document getter.
      const ownerSplitResources = splitResources;
      const runtimeColorSchemeSource = ownerSplitResources
        ? {
            getter: ownerGetMeta,
            subscribe: (listener: () => void) =>
              ownerSplitResources.environment.subscribe(listener),
          }
        : this._defaultColorSchemeSource;
      if (!shadow && this._defaultColorSchemeSource) {
        releasePortalColorScheme = registerWebComponentPortalColorScheme(thisEl, () => {
          if (
            isOwnerActive() &&
            this._instanceToken === instanceToken &&
            owner.hasView &&
            thisEl.isConnected
          )
            this._defaultColorSchemeSource?.reconcileForView();
        });
      }
      this._hostDisplay = installDefaultHostDisplay(thisEl, {
        displayOwner: split || rootSurface ? 'presentation' : 'fallback',
      });

      const rawPropsSource: RawPropsSource<Props> = {
        debugName: `${tagName}#raw-props`,
        get(): Readonly<Props & PropsBaseType> {
          const p = getElementProps(thisEl) ?? getProps(thisEl) ?? ({} as Partial<Props>);
          return p as unknown as Readonly<Props & PropsBaseType>;
        },
        subscribe(cb) {
          const mo = new MutationObserver((records) => {
            for (const r of records) {
              if (r.type === 'attributes') {
                cb();
                break;
              }
            }
          });

          propsObservers.add(mo);
          mo.observe(thisEl, { attributes: true });
          return () => {
            mo.disconnect();
            propsObservers.delete(mo);
          };
        },
      };

      const runInCallbackScope = (fn: () => void) => {
        if (runFocusCallbackScope) {
          runFocusCallbackScope(fn);
          return;
        }
        fn();
      };
      const setExposes = (record: Record<string, unknown>) => {
        if (!isOwnerActive()) return;
        this._exposes = record;
      };

      // Admit split effects before forwarding the mounted phase to observers.
      let admitViewProjection: (() => void) | null = null;
      type PortalAcquisition = { epoch: number; release: () => void };
      let portalAcquisition: PortalAcquisition | null = null;
      let completedMountAcquisition: PortalAcquisition | null = null;
      let currentMountPhase: Extract<RuntimeLifecycleEvent, { type: 'mount.phase' }> | undefined;
      const releaseAcquisition = (acquisition: PortalAcquisition | null) => {
        if (!acquisition) return;
        if (completedMountAcquisition === acquisition) completedMountAcquisition = null;
        if (portalAcquisition === acquisition) portalAcquisition = null;
        acquisition.release();
      };

      const clearSlotProjector = () => {
        const projector = this._slotProjector;
        this._slotProjector = null;
        projector?.disconnect();
      };

      const setViewDetached = (detached: boolean) => {
        // A native attribute reaction can synchronously reopen this view.
        // Stop old delivery before it can enable the current gate again.
        if (detached) currentEventGate?.disable();
        thisEl.toggleAttribute(PUI_VIEW_DETACHED_ATTR, detached);
        if (detached) return;
        const gate = currentEventGate;
        schedule(() => {
          if (
            !isOwnerActive() ||
            this._instanceToken !== instanceToken ||
            currentEventGate !== gate ||
            !thisEl.isConnected ||
            thisEl.hasAttribute(PUI_VIEW_DETACHED_ATTR)
          )
            return;
          gate?.enable();
          completeCleanup([
            () => thisEl[NOTIFY_FOCUS_TARGET_READY](),
            ...Array.from(
              thisEl.querySelectorAll<ProtoElement>('[data-pui-root]'),
              (descendant) => () => descendant[NOTIFY_FOCUS_TARGET_READY]?.()
            ),
          ]);
        });
      };

      const releaseRenderedChildren = () => {
        if (nativeLinkTarget) {
          nativeLinkProjectionObserver?.disconnect();
          nativeLinkProjectionObserver = null;
          if (!shadow) {
            const external =
              this._slotProjector?.collectSlotPoolBeforeCommit() ??
              Array.from(nativeLinkTarget.childNodes);
            clearSlotProjector();
            nativeLinkTarget.replaceChildren();
            nativeLinkTarget.remove();
            thisEl.append(...external);
          } else {
            nativeLinkTarget.replaceChildren();
            nativeLinkTarget.remove();
            clearSlotProjector();
          }
          return;
        }
        if (shadow) {
          completeCleanup([
            () => {
              if (splitResources) splitResources.surface.clearRenderedChildren();
              else thisRoot.replaceChildren();
            },
            clearSlotProjector,
          ]);
          return;
        }

        this._imageViewTarget?.remove();
        this._filePickerTarget?.remove();

        const projector = this._slotProjector;
        if (!projector) return;
        const externalChildren = projector.collectSlotPoolBeforeCommit();
        projector.disconnect();
        this._slotProjector = null;
        thisEl.replaceChildren(...externalChildren);
      };

      const createHostSession = (wiring: ReturnType<typeof createHostWiring>) =>
        createWebComponentHostSession({
          proto: runtimeProto,
          createChild: (child) => createAuthoredChild(child, opt),
          tagName,
          shadow,
          host: thisEl,
          root: this._explicitSurface ?? nativeLinkTarget ?? thisRoot,
          rootSurface,
          shadowViewTarget: splitResources?.surface,
          schedule: (task) => {
            const acquisition = completedMountAcquisition;
            completedMountAcquisition = null;
            try {
              const finish = () => {
                try {
                  task();
                } finally {
                  // Include the mounted callback's synchronous projection flush.
                  releaseAcquisition(acquisition);
                }
              };
              schedule(() => {
                // 同步移除可能先于挂载回调。让断开检查点先撤销旧视图，
                // 仍执行 Runtime 的完成任务，按原有 epoch 判定结清挂载。
                if (acquisition && !thisEl.isConnected) queueMicrotask(finish);
                else finish();
              });
            } catch (error) {
              // Submission may throw before the callback runs, even after reentry.
              releaseAcquisition(acquisition);
              throw error;
            }
          },
          rawPropsSource,
          getInstanceAssociations: () => getElementAssociations(thisEl),
          viewOperations: { capture: () => owner.captureViewOperation() },
          textControlTarget: this._textControlTarget,
          imageViewTarget: this._imageViewTarget,
          filePickerTarget: this._filePickerTarget,
          wiring,
          eventGate: {
            enable: () => {
              mountNativeLink();
              if (isOwnerActive() && !thisEl.hasAttribute(PUI_VIEW_DETACHED_ATTR))
                currentEventGate?.enable();
            },
            disable: () => currentEventGate?.disable(),
            dispose: () => owner.disposeView(),
          },
          router: {
            dispose: () => owner.disposeView(),
          },
          onCallerProjectionRestored: () => {
            if (!ownerResourcesReleased && this._instanceToken === instanceToken)
              this._callerProjectionRestoredFor = instanceToken;
          },
          onLifecycleCheckpoint: opt.diagnostics?.onLifecycleCheckpoint,
          onLifecycleEvent: (event) => {
            const finishingAcquisition =
              event.type === 'mount.phase' &&
              event.phase === 'mounted' &&
              portalAcquisition?.epoch === event.epoch
                ? portalAcquisition
                : null;
            if (event.type === 'mount.phase') {
              currentMountPhase = event;
              if (event.phase !== 'mounted') focusIngressReady = false;
              if (event.phase === 'mounting') {
                releaseAcquisition(portalAcquisition);
                portalAcquisition = {
                  epoch: event.epoch,
                  release: beginWebComponentPortalViewAcquisition(thisEl),
                };
              } else if (event.phase !== 'mounted' && portalAcquisition?.epoch === event.epoch) {
                releaseAcquisition(portalAcquisition);
              }
            }
            try {
              if (event.type === 'mount.phase' && event.phase === 'mounted')
                admitViewProjection?.();
              opt.diagnostics?.onLifecycleEvent?.(event);
              // Projection and diagnostics can synchronously advance the phase or retire the owner.
              if (
                event === currentMountPhase &&
                event.phase === 'mounted' &&
                !ownerResourcesReleased &&
                !this._terminalDisposing &&
                this._instanceToken === instanceToken
              ) {
                focusIngressReady = true;
                if (thisEl.isConnected) this[NOTIFY_FOCUS_TARGET_READY]();
              }
            } catch (error) {
              if (event === currentMountPhase) focusIngressReady = false;
              releaseAcquisition(finishingAcquisition);
              throw error;
            }
            // Runtime schedules this epoch only after notification returns normally.
            if (finishingAcquisition && portalAcquisition === finishingAcquisition)
              completedMountAcquisition = finishingAcquisition;
          },
          getSlotProjector: () => this._slotProjector,
          ensureSlotProjector: () => {
            if (!this._slotProjector)
              this._slotProjector = new SlotProjector(
                rootSurface ? thisEl : (nativeLinkTarget ?? thisEl),
                this._explicitSurface ?? undefined
              );
            return this._slotProjector;
          },
          clearSlotProjector,
          onAfterUnmount: () => {
            try {
              releaseOwnerResources();
            } finally {
              this._terminalCleanupComplete = true;
            }
          },
          initialMount: 'manual',
        });

      const attachView = (initial = false) => {
        if (!isOwnerActive()) return;
        if (owner.hasView) {
          setViewDetached(false);
          return;
        }

        // Share the acquired final-style lease between Feedback and rollback.
        // Acquisition may succeed before any frame or capability attachment;
        // retire before invoking user cleanup so throwing cleanup is once-only.
        let acquiredFinalStyleSink: FinalStyleSink | undefined;
        let finalStyleSinkReleased = false;
        let finalStyleSinkView = 0;
        const releaseFinalStyleSink = (view = finalStyleSinkView) => {
          if (finalStyleSinkReleased || !acquiredFinalStyleSink) return;
          finalStyleSinkReleased = true;
          acquiredFinalStyleSink.release(view);
        };
        let disposed = false;
        let focusRetryGeneration = 0;
        let disposeFocusBridge: (() => void) | null = null;
        let releaseRequestedTargetReady: (() => void) | undefined;
        const resources: {
          eventGate?: ReturnType<typeof createEventGate>;
          router?: ReturnType<typeof createWebProtoEventRouter>;
          applier?: ReturnType<typeof createOwnedTwTokenApplier>;
          splitEffects?: ReturnType<typeof createShadowSplitEffectsPort>;
          percentageSource?: ReturnType<typeof captureShadowPercentageSource>;
          nativeReadiness?: ReturnType<typeof registerNativeFocusReadiness>;
        } = {};
        const disposeView = () => {
          if (disposed) return;
          disposed = true;
          focusRetryGeneration += 1;
          const releases = [
            releaseFinalStyleSink,
            () => resources.eventGate?.disable(),
            () => resources.eventGate?.dispose(),
            () => {
              const release = releaseRequestedTargetReady;
              releaseRequestedTargetReady = undefined;
              release?.();
            },
            () =>
              resources.router &&
              unbindLogicalEventTarget(instanceToken, resources.router.rootTarget),
            () => resources.router?.dispose(),
            () => {
              const release = disposeFocusBridge;
              disposeFocusBridge = null;
              release?.();
            },
            () => resources.applier?.clear(),
            () => resources.splitEffects?.dispose(),
            releaseRenderedChildren,
            () => {
              if (currentEventGate === resources.eventGate) {
                currentEventGate = null;
                this._focusTargetRetryScheduled = false;
              }
              if (currentRouter === resources.router) currentRouter = null;
              if (this._applier === resources.applier) this._applier = null;
              this._hostDisplay?.sync();
            },
            // Invalidation can synchronously replay user focus. Release the
            // old view first, and retain that failure after all cleanup.
            () => resources.nativeReadiness?.(),
          ];
          try {
            completeCleanup(releases);
          } finally {
            if (releaseCurrentView === disposeView) releaseCurrentView = null;
            if (this._pendingViewCleanup === disposeView) this._pendingViewCleanup = null;
          }
        };
        releaseCurrentView = this._pendingViewCleanup = disposeView;
        try {
          // Native view teardown may detach its carrier without retiring the
          // instance. Remount the declared carrier before reacquiring modules.
          if (this._explicitSurface && this._explicitSurface.parentNode !== thisRoot)
            thisRoot.appendChild(this._explicitSurface);
          if (splitResources && this._textControlTarget)
            splitResources.surface.replaceRenderedChildren([this._textControlTarget]);
          const splitEffects = (resources.splitEffects = splitResources
            ? createShadowSplitEffectsPort({
                host: thisEl,
                surface: splitResources.surface.element,
                artifact: splitResources.artifact.artifact,
                prototypeName: proto.name,
                capturePercentageSource: () => {
                  if (resources.percentageSource) return resources.percentageSource;
                  const session = owner.session;
                  // Expose State Web owns the boundary projection; the distinct
                  // surface is only a selector mirror. Reuse that canonical operand
                  // without a second writer or presentation-target receipt.
                  return (resources.percentageSource = captureShadowPercentageSource({
                    host: thisEl,
                    exposeState: session?.caps.getPort<ExposeStatePort>('expose-state'),
                    exposeStateWeb: session?.caps.getPort<ExposeStateWebPort>('expose-state-web'),
                    isOwnerCurrent: () =>
                      !!session &&
                      owner.session === session &&
                      !disposed &&
                      isOwnerActive() &&
                      this._instanceToken === instanceToken,
                  }));
                },
              })
            : undefined);
          const eventGate = (resources.eventGate = createEventGate());
          const eventPort = owner.session?.caps.getPort<EventPort>('event');
          const router = (resources.router = createWebProtoEventRouter({
            rootRegistrations: eventPort,
            globalKeyDown: eventPort?.hasGlobalRegistration?.('key.down') !== false,
            globalKeyUp: eventPort?.hasGlobalRegistration?.('key.up') !== false,
            rootEl: explicitCarrier ?? thisEl,
            instanceRoot: thisEl,
            // The eager native bridge owns focus/blur before provider construction.
            // Router subscriptions stay on a private target, avoiding a second
            // Shadow-retargeted host observation of the same physical event.
            focusEventTarget:
              this._textControlTarget || nativeLinkTarget ? new EventTarget() : undefined,
            isSemanticEventRouteCandidate: isLogicalEventRouteCandidate,
            instanceToken: instanceToken,
            resolveSemanticEventRoute: resolveLogicalTriggerEventRouteForTarget,
            globalEl: this._globalEventTarget,
            isEnabled: () => eventGate.isEnabled?.() ?? true,
          }));
          bindLogicalEventTarget(instanceToken, router.rootTarget);
          let finalStyleEntries: readonly RootStyleEntry[] = [];
          let splitOwnedTokens = new Set<string>();
          const applier = (resources.applier = splitEffects
            ? {
                apply(tokens: string[]) {
                  if (disposed) return;
                  const byToken = new Map(finalStyleEntries.map((entry) => [entry.token, entry]));
                  const entries = tokens.map((token) => {
                    const entry = byToken.get(token);
                    if (!entry) throw new Error(`shadow-split:missing visual provenance:${token}`);
                    return entry;
                  });
                  effectsPort.queueStyle(createRootStyleEffect(entries));
                  effectsPort.requestFlush();
                  splitOwnedTokens = new Set(tokens);
                },
                clear() {
                  splitOwnedTokens.clear();
                  // Terminal cleanup retires effects separately, even if another
                  // release throws. Never write through an already-retired view.
                  if (disposed) return;
                  effectsPort.queueStyle(createRootStyleEffect([]));
                  effectsPort.requestFlush();
                },
                getOwned: () => splitOwnedTokens,
              }
            : this._textControlTarget
              ? createNativeTextLayoutApplier(
                  thisEl,
                  this._textControlTarget,
                  () => finalStyleEntries,
                  { onChange: () => this._hostDisplay?.sync() }
                )
              : createOwnedTwTokenApplier(
                  explicitCarrier ??
                    this._imageViewTarget ??
                    this._filePickerTarget ??
                    this._nativeLinkTarget ??
                    thisEl,
                  {
                    onChange: () => this._hostDisplay?.sync(),
                  }
                ));
          const applyTokens = applier.apply;
          applier.apply = (tokens) => {
            applyTokens(tokens);
            // A live style commit supersedes a transport snapshot, including an
            // explicit empty frame. Physical disconnect clear() does not.
            if (this._applier === applier && this._pendingOwnedTokens !== null)
              this._pendingOwnedTokens = Array.from(applier.getOwned());
          };
          currentEventGate = eventGate;
          currentRouter = router;
          // Split owns its role-aware styles across synchronous DOM moves.
          this._applier = splitEffects ? null : applier;
          if (this._textControlTarget || nativeLinkTarget) {
            // Native focus/blur do not bubble from the physical text control.
            // Route the trusted physical event through the adapter-private host
            // ingress: Proto focus facts update without emitting a second public
            // native-looking event from the custom-element boundary.
            const control: HTMLElement = (this._textControlTarget ?? nativeLinkTarget)!;
            // Bind native focus/blur directly on the known control so the
            // callback receives the real DOM event object with target/currentTarget
            // intact. The private transport preserves both the declared type and
            // the physical event identity without dispatching a second public
            // boundary event.
            const onFocus = (event: FocusEvent) => {
              if (event.target === control) router.dispatchHostRootEvent('focus', event);
            };
            const onBlur = (event: FocusEvent) => {
              if (event.target === control) router.dispatchHostRootEvent('blur', event);
            };
            disposeFocusBridge = () => {
              control.removeEventListener('focus', onFocus);
              control.removeEventListener('blur', onBlur);
            };
            control.addEventListener('focus', onFocus);
            control.addEventListener('blur', onBlur);
          }

          resources.nativeReadiness = registerNativeFocusReadiness(
            instanceToken,
            {
              isReady: () =>
                !disposed &&
                isOwnerActive() &&
                this._instanceToken === instanceToken &&
                currentEventGate === eventGate &&
                focusIngressReady &&
                eventGate.isEnabled() &&
                thisEl.isConnected &&
                !thisEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
              // Text controls use a physical control target while logical ownership
              // stays on the custom element. Both are roots of this same view.
              getNativeTarget: () =>
                explicitCarrier ?? this._textControlTarget ?? nativeLinkTarget ?? thisEl,
              subscribe: (listener) => {
                this._focusTargetReadyListeners.add(listener);
                return () => this._focusTargetReadyListeners.delete(listener);
              },
            },
            { deferPublication: true }
          );

          // Rules finish their semantic replacement even when a host sink fails.
          // During acquisition, retain a split admission failure without queuing
          // an observer error, then reject the complete view transaction below.
          // Once acquired, ordinary projection failures keep their usual path.
          let acquiringProjection = true;
          let acquisitionFailed = false;
          let acquisitionError: unknown;
          const project = (action: () => void) => {
            if (acquiringProjection && acquisitionFailed) return;
            try {
              action();
            } catch (error) {
              if (!acquiringProjection) throw error;
              acquisitionFailed = true;
              acquisitionError = error;
            }
          };
          const ordinaryEffects = createWebEffectsPort(applier);
          const effectsPort: EffectsPort = splitEffects
            ? {
                queueStyle: (handle) => project(() => splitEffects.queueStyle(handle)),
                // Validate every acquisition snapshot, but publish only the
                // completed initial Rules projection. Intermediate setup paint
                // is not an animated predecessor of the first admitted frame.
                requestFlush: () => {
                  if (!acquiringProjection) project(() => splitEffects.requestFlush());
                },
                flushNow: () => {
                  if (!acquiringProjection) project(() => splitEffects.flushNow?.());
                },
              }
            : this._textControlTarget
              ? {
                  ...ordinaryEffects,
                  queueStyle(handle) {
                    finalStyleEntries = readRootStyleEntries(handle, 'setup');
                    ordinaryEffects.queueStyle(handle);
                  },
                }
              : ordinaryEffects;
          const deferredVisualSink = opt.createVisualSink
            ? createDeferredViewVisualSink(
                () => opt.createVisualSink!(explicitCarrier ?? thisEl, effectsPort),
                (frame) => {
                  effectsPort.queueStyle({ ...frame.style, tokens: [...frame.style.tokens] });
                  effectsPort.requestFlush();
                }
              )
            : undefined;
          // View acquisition installs capabilities and evaluates initial Rules in
          // one synchronous transaction. Intermediate snapshots are not a
          // committed host frame and must not retire a valid server paint lease.
          let pendingVisualFrame: VisualFeedbackFrame | null = null;
          const visualFeedbackSink: VisualFeedbackSink | undefined = deferredVisualSink
            ? {
                commit(frame) {
                  if (acquiringProjection) pendingVisualFrame = frame;
                  else deferredVisualSink.commit(frame);
                },
                release(view) {
                  if (pendingVisualFrame?.view === view) pendingVisualFrame = null;
                  deferredVisualSink.release(view);
                },
              }
            : undefined;
          const visualTarget = explicitCarrier ?? thisEl;
          const rawFinalStyleSink = visualFeedbackSink
            ? undefined
            : (getExperimentalVisualConsumer(proto)?.(
                visualTarget,
                applier,
                createOwnedVisualSurface(thisEl, explicitCarrier ?? thisRoot)
              ) ??
              (proto.modules?.some((declaration) => declaration.id === OWNED_MATERIAL_ID)
                ? createOpaqueMaterialVisualSink(visualTarget, applier)
                : undefined));
          acquiredFinalStyleSink = rawFinalStyleSink;
          const finalStyleSink: FinalStyleSink | undefined = rawFinalStyleSink
            ? {
                commit(frame) {
                  if (finalStyleSinkReleased) throw new Error('Retired material visual sink');
                  finalStyleSinkView = frame.view;
                  if (splitEffects || thisEl._textControlTarget) {
                    if (splitEffects && !('entries' in frame.style))
                      throw new Error('shadow-split:root-provenance');
                    finalStyleEntries = readRootStyleEntries(
                      { ...frame.style, tokens: [...frame.style.tokens] },
                      'setup'
                    );
                  }
                  rawFinalStyleSink.commit(frame);
                },
                release: releaseFinalStyleSink,
              }
            : undefined;
          const admitProjection = () => {
            if (!acquiringProjection) return;
            // Retire before committing the sink, which can reenter host code.
            admitViewProjection = null;
            acquiringProjection = false;
            if (acquisitionFailed) throw acquisitionError;
            splitEffects?.requestFlush();
            if (pendingVisualFrame) {
              const frame = pendingVisualFrame;
              pendingVisualFrame = null;
              deferredVisualSink!.commit(frame);
            }
          };
          admitViewProjection = splitResources ? admitProjection : null;
          owner.attachView({
            modules: createWebComponentModules({
              el: thisEl,
              rootSurface: explicitCarrier,
              splitSurface: Boolean(splitResources),
              surfaceProjection: this._a11yProjection,
              feedbackSurfaceProjection: this._surfaceProjection,
              instanceToken: instanceToken,
              router,
              rawPropsSource,
              effectsPort,
              visualFeedbackSink,
              residentMotion: opt.residentMotion,
              shader: opt.shader,
              subscribeDocumentChange: (listener) => {
                this._documentChangeListeners.add(listener);
                if (this._pendingPresentationDocument)
                  listener(this._pendingPresentationDocument, 'retire');
                return () => {
                  this._documentChangeListeners.delete(listener);
                };
              },
              materialBindingFactory: proto.modules?.some(
                (declaration) => declaration.id === OWNED_MATERIAL_ID
              )
                ? createOwnedMaterialBinding
                : undefined,
              finalStyleSink,
              getMeta: ownerGetMeta,
              colorSchemeSource: runtimeColorSchemeSource,
              preferenceSource,
              styleSupportSource,
              viewportSource,
              textControlTarget: this._textControlTarget,
              imageViewTarget: this._imageViewTarget,
              filePickerTarget: this._filePickerTarget,
              nativeLinkTarget,
              overlayModal: this._overlayModal,
              exposeStateWebMode,
              scrollProjection,
              setExposes,
              runInCallbackScope,
              isViewReady: () =>
                !disposed &&
                isOwnerActive() &&
                thisEl.isConnected &&
                !thisEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
              isEntryAcquisitionReady: (target) => {
                releaseRequestedTargetReady?.();
                releaseRequestedTargetReady = undefined;
                if (isFocusTargetOwnerReady(target)) return true;
                releaseRequestedTargetReady = subscribeFocusTargetOwnerReady(target, () => {
                  if (disposed || !isOwnerActive()) return;
                  releaseRequestedTargetReady?.();
                  releaseRequestedTargetReady = undefined;
                  this[NOTIFY_FOCUS_TARGET_READY]();
                });
                return false;
              },
              subscribeTargetReady: (listener: () => void) => {
                this._focusTargetReadyListeners.add(listener);
                return () => this._focusTargetReadyListeners.delete(listener);
              },
              focusIntentState: this._focusIntentState,
              onFocusIntent: () => {
                this._focusTargetRetryCount = 0;
                focusRetryGeneration += 1;
                this._focusTargetRetryScheduled = false;
              },
              onFocusPendingReleased: () => {
                focusRetryGeneration += 1;
                this._focusTargetRetryScheduled = false;
                const release = releaseRequestedTargetReady;
                releaseRequestedTargetReady = undefined;
                release?.();
              },
              onFocusAcquired: () => {
                this._focusTargetRetryCount = 0;
                // Completion retires queued work for this intent in the current view.
                focusRetryGeneration += 1;
                this._focusTargetRetryScheduled = false;
                releaseRequestedTargetReady?.();
                releaseRequestedTargetReady = undefined;
              },
              retryTargetReady: () => {
                if (
                  this._focusTargetRetryScheduled ||
                  this._focusTargetRetryCount >= MAX_FOCUS_TARGET_RETRIES
                ) {
                  return;
                }
                this._focusTargetRetryScheduled = true;
                this._focusTargetRetryCount += 1;
                const generation = focusRetryGeneration;
                scheduleAfterWebLayout(
                  this,
                  () => {
                    if (disposed || !isOwnerActive() || generation !== focusRetryGeneration) return;
                    this._focusTargetRetryScheduled = false;
                    this[NOTIFY_FOCUS_TARGET_READY]();
                  },
                  schedule
                );
              },
              overlayLayerScheduler,
            }),
            disposeView,
            isViewAdmitted: () =>
              !disposed &&
              isOwnerActive() &&
              (thisEl.isConnected || isWebComponentOwnedRelocating(thisEl)) &&
              !thisEl.closest(`[${PUI_VIEW_DETACHED_ATTR}]`),
            createSession: createHostSession,
          });
          // Presence may defer the mounted transition; admit the completed acquisition now.
          // Non-split views retain their existing post-attach admission boundary.
          admitProjection();
        } catch (error) {
          admitViewProjection = null;
          // Initial failure is retired by the guarded connection transaction,
          // so callback reentry cannot race a partly cleaned logical owner.
          if (initial) throw error;
          // Retained remount failure releases the view while preserving its owner.
          try {
            if (owner.hasView) void owner.detachView().catch(() => {});
          } catch {}
          try {
            disposeView();
          } catch {}
          throw error;
        }
        // A retained owner already has its terminal disposer and public binding.
        // Publication failure leaves this fully owned view available for cleanup.
        // The initial connection's enclosing transaction still rolls back on it.
        setViewDetached(false);
        resources.nativeReadiness!.publish();
      };

      let latestIntentVersion = 0;
      let reconciliation = Promise.resolve();
      let initializingOwner = true;
      let initialPresent = true;
      const reconcileIntent = (snapshot: { present: boolean }) => {
        if (!isOwnerActive()) return;
        if (initializingOwner) {
          initialPresent = snapshot.present;
          return;
        }
        const requestVersion = ++latestIntentVersion;
        const wasConcealing = this._portalConceal.cancel();
        if (!isOwnerActive() || requestVersion !== latestIntentVersion) return;
        if (!snapshot.present) {
          currentEventGate?.disable();
          // The shared marker immediately projects not-present intent. The
          // existing barrier only delays physical retirement.
          setViewDetached(true);
          if (!isOwnerActive() || requestVersion !== latestIntentVersion) return;
          // Keep the owned conceal lease and its cleanup/reentry protection
          // while the existing rendering barrier retains the portal projection.
          if (isWebComponentPortaled(thisEl)) this._portalConceal.conceal();
          if (!isOwnerActive() || requestVersion !== latestIntentVersion) return;
        }
        if (
          snapshot.present &&
          owner.hasView &&
          (wasConcealing || thisEl.hasAttribute(PUI_VIEW_DETACHED_ATTR))
        ) {
          // Marker-first close can reenter before concealment starts. The
          // retained epoch never unmounted, so project the newer present intent
          // immediately instead of queuing it behind the old retirement.
          setViewDetached(false);
          return;
        }
        queueMicrotask(() => {
          reconciliation = reconciliation
            .then(async () => {
              if (
                !isOwnerActive() ||
                requestVersion !== latestIntentVersion ||
                !thisEl.isConnected ||
                this._controller !== hostSession.controller
              ) {
                return;
              }
              if (snapshot.present) {
                attachView();
              } else if (owner.hasView) {
                const conceal = this._portalConceal.wait();
                if (conceal) await conceal;
                if (
                  !isOwnerActive() ||
                  requestVersion !== latestIntentVersion ||
                  !thisEl.isConnected ||
                  this._controller !== hostSession.controller
                )
                  return;
                if (!snapshot.present) setViewDetached(true);
                await owner.detachView();
              }
            })
            .catch((error) => {
              queueMicrotask(() => {
                throw error;
              });
            });
        });
      };

      const ownerModules = createWebComponentOwnerModules({
        el: thisEl,
        rootSurface: explicitCarrier,
        splitSurface: Boolean(splitResources),
        instanceToken,
        rawPropsSource,
        getMeta: ownerGetMeta,
        colorSchemeSource: runtimeColorSchemeSource,
        preferenceSource,
        styleSupportSource,
        viewportSource,
        textControlTarget: this._textControlTarget,
        imageViewTarget: this._imageViewTarget,
        filePickerTarget: this._filePickerTarget,
        nativeLinkTarget,
        exposeStateWebMode,
        setExposes,
        runInCallbackScope,
        overlayLayerScheduler,
      });
      const hostSession = owner.initialize({
        modules: ownerModules,
        createSession: createHostSession,
        onViewIntent: reconcileIntent,
      });
      initializingOwner = false;
      runFocusCallbackScope = hostSession.invokeInCallbackScope;
      this._anatomyPort = hostSession.caps.getPort<AnatomyPort>('anatomy') ?? null;

      if (initialPresent) attachView(true);
      else setViewDetached(true);

      const { controller, kernel } = hostSession;
      if (kernel && kernel.run) {
        (kernel.run as any).host = { get: () => thisEl };
      }

      installDebugHooks(thisEl, hostSession.caps);

      (this as any).update = () => controller.update();

      (this as any).getExposes = () => {
        if (!this.isConnected) return {};
        return scopedExposesReader.read(this._exposes ?? {});
      };

      (this as unknown as { setProps?(v: Record<string, unknown>): void }).setProps = (
        next: Record<string, unknown>
      ) => {
        setElementProps(thisEl, next);
        controller.update();
      };

      this._controller = controller;
      bindController(this, controller);
    }

    private [NOTIFY_FOCUS_TARGET_READY](): void {
      if (this._terminalDisposing) return;
      completeCleanup(Array.from(this._focusTargetReadyListeners));
    }

    disconnectedCallback() {
      if (this._terminalDisposing) return;
      // Invalidate only unfulfilled source operations. Terminal retirement keeps
      // its existing deferred policy; exact adapter-owned transport is retained.
      if (!isWebComponentOwnedRelocating(this)) this._withdrawViewOperations?.();
      // A queued connect may observe this element disconnected and return
      // before restoring. A second disconnect must not replace the retained
      // logical frame with the physically cleared token set.
      if (this._pendingOwnedTokens === null)
        this._pendingOwnedTokens = this._applier ? Array.from(this._applier.getOwned()) : null;
      this._applier?.clear();
      this._hostDisplay?.sync();

      const disconnectVersion = ++this._disconnectVersion;
      const instanceToken = this._instanceToken;

      queueMicrotask(async () => {
        // Reconnect restores its own style synchronously. A superseded
        // checkpoint must not consume the snapshot of a later disconnect.
        if (this._instanceToken !== instanceToken || this._disconnectVersion !== disconnectVersion)
          return;
        // Revoke material at the existing disconnect checkpoint. Removing a
        // live destination is outside continuity guarantees; do not relocate a
        // focused subtree or add a second close owner to recover it.
        refreshWebComponentPortalProjection(this);
        if (this.isConnected) {
          this._pendingOwnedTokens = null;
          return;
        }

        await this.retireOwner();
      });
    }
    private async retireOwner(): Promise<void> {
      if (this._terminalDisposing) return;
      this._terminalDisposing = true;
      this._withdrawViewOperations?.();
      this._withdrawViewOperations = null;
      this._terminalReconnectRequested = false;
      const token = this._instanceToken;
      const dispose = this._invokeUnmounted;
      this._invokeUnmounted = null;
      const pendingViewCleanup = this._pendingViewCleanup;
      this._pendingViewCleanup = null;
      const releaseOwnerResources = this._releaseOwnerResources;
      this._releaseOwnerResources = null;
      let pending: void | Promise<void>;
      let failed = false;
      let firstError: unknown;
      let cleanupFailed = false;
      let cleanupError: unknown;
      let released = false;
      const releaseTerminal = () => {
        if (released) return;
        released = true;
        const reconnectRequested = this._terminalReconnectRequested;
        this._terminalReconnectRequested = false;
        this._terminalDisposing = false;
        if (reconnectRequested && this.isConnected)
          queueMicrotask(() => {
            if (this.isConnected && !this._mountedOnce && !this._terminalDisposing)
              this.connectedCallback();
          });
      };
      try {
        try {
          abandonWebComponentPortalProjection(this);
        } catch (error) {
          failed = true;
          firstError = error;
        }
        try {
          pending = dispose?.();
        } catch (error) {
          if (!failed) {
            failed = true;
            firstError = error;
          }
        }
        // Retire the old published owner before awaiting its callback result.
        // Reentrant connects are held until all session cleanup has settled.
        try {
          completeCleanup([
            () => this._portalConceal.cancel(),
            () => this._globalEventTarget.setTarget(null),
            () => pendingViewCleanup?.(),
            () => releaseOwnerResources?.(),
            () => this._defaultKeyedMetaSources?.dispose(),
            () => this._releaseSplitResources(),
            () => {
              this._slotProjector?.disconnect();
              this._slotProjector = null;
            },
            () => {
              this._applier?.clear();
              this._applier = null;
            },
            () => {
              this._hostDisplay?.disconnect();
              this._hostDisplay = null;
            },
            () => {
              this._focusTargetReadyListeners.clear();
              this._exposes = {};
            },
            () => unbindController(this),
            () => removeDebugHooks(this),
            () => unbindProtoInstance(token, this),
            () => bindLogicalParent(token, null),
            () => {
              this._controller = null;
              this._anatomyPort = null;
              this._callerProjectionRestoredFor = null;
              this._mountedOnce = false;
              this._pendingOwnedTokens = null;
            },
          ]);
        } catch (error) {
          cleanupFailed = true;
          cleanupError = error;
        }
        // Unlock only after both the session tail and this invocation's
        // published-owner cleanup are complete. Normal reconnect stays sync.
        if (this._terminalCleanupComplete) releaseTerminal();
        try {
          await pending!;
        } catch (error) {
          if (!failed) {
            failed = true;
            firstError = error;
          }
        }
      } finally {
        // Once-only release cannot alter a newer owner while an older error
        // promise completes after an ordinary synchronous reconnect.
        releaseTerminal();
      }
      if (failed) throw firstError;
      if (cleanupFailed) throw cleanupError;
    }
  }

  return ProtoElement;
}
