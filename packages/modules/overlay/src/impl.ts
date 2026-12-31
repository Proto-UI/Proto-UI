import { runAllSteps as completeOverlayResourceWork } from '@proto.ui/core/internal';
import { OverlayTargetAlignment } from './target-alignment-binding';
import { OverlaySizeMatch } from './size-match-binding';
import { joinEscapeScope, ownsEscapeSample } from './escape-coordinator';
import type {
  BoundaryHandle,
  CapsVaultView,
  ObservedStateHandle,
  OverlayConfig,
  OverlayConfigPatch,
  OverlayDismissReason,
  OverlayPositionPatch,
  OverlayModuleHandle,
  MountPhase,
  ProtoPhase,
  OverlayReason,
  OverlayRegistration,
  AnchoredPositionHandle,
  AvailableLayoutFrame,
  AvailableSpaceHandle,
  AnchoredPositionSnapshot,
  AnatomyPartView,
} from '@proto.ui/core';
import { mergeMeta, ModuleBase, pushOverrideWarning } from '@proto.ui/module-base';
import type { EventPort } from '@proto.ui/module-event';
import type { BoundaryPort } from '@proto.ui/module-boundary';
import type { StateEvent } from '@proto.ui/types';
import { HOST_ELEMENT_CAP } from '@proto.ui/core';
import {
  OVERLAY_GLOBAL_MOUNT_CAP,
  OVERLAY_LAYER_SCHEDULER_CAP,
  OVERLAY_MODAL_CAP,
  OVERLAY_TARGET_HOST_CAP,
  type OverlayGlobalMount,
  type OverlayLayerScheduler,
  type OverlayModal,
} from './caps';

type OverlayAnatomyPort = ConstructorParameters<typeof OverlayTargetAlignment>[0];

const DEFAULT_CONFIG: OverlayConfig = Object.freeze({
  defaultOpen: false,
  closeOnEscape: false,
  closeOnOutsidePress: false,
  closeOnFocusOutside: false,
  closeOnAnchorPress: false,
  closeOnTriggerPress: false,
  boundaryStack: true,
  placement: 'bottom',
  align: 'start',
  sideOffset: 4,
  alignOffset: 0,
  anchored: false,
  availableSpace: false,
  strategy: 'absolute',
  avoidCollisions: true,
  collisionBoundary: 'clippingAncestors',
  collisionPadding: 0,
  excludeAnchorTranslation: false,
  overAnchor: false,
  entry: 'content',
  restore: 'trigger',
  portal: false,
  modal: false,
  layerRole: 'overlay',
  layerOffset: 0,
});

const CONFIG_PATCH_FIELDS = [
  'defaultOpen',
  'closeOnEscape',
  'closeOnOutsidePress',
  'closeOnFocusOutside',
  'closeOnAnchorPress',
  'closeOnTriggerPress',
  'boundaryStack',
  'placement',
  'align',
  'sideOffset',
  'alignOffset',
  'anchored',
  'availableSpace',
  'availableLayout',
  'strategy',
  'avoidCollisions',
  'collisionBoundary',
  'collisionPadding',
  'excludeAnchorTranslation',
  'overAnchor',
  'x',
  'y',
  'anchorWidth',
  'anchorHeight',
  'arrowWidth',
  'arrowHeight',
  'arrowRadius',
  'arrowPadding',
  'entry',
  'restore',
  'portal',
  'modal',
  'layerRole',
  'layerOffset',
] as const;

function createObservedHandle<T>(initialValue: T) {
  let value = initialValue;
  const watchers = new Set<(run: any, e: StateEvent<T>) => void>();

  const handle: ObservedStateHandle<T, any> = {
    get: () => value,
    watch: (cb) => {
      watchers.add(cb as any);
      return () => {
        watchers.delete(cb as any);
      };
    },
  };

  return {
    handle: Object.freeze(handle),
    set(next: T, reason?: unknown) {
      if (Object.is(next, value)) return;
      const prev = value;
      value = next;
      const event: StateEvent<T> = { type: 'next', next, prev, reason };
      for (const watcher of watchers) {
        watcher(undefined as any, event);
      }
    },
  };
}

type HostResourceLease = {
  target?: unknown;
  acquiring: boolean;
  revoked: boolean;
  release: (() => void) | null;
};

function revokeHostResource(lease: HostResourceLease): void {
  lease.revoked = true;
  if (lease.acquiring) return;
  const release = lease.release;
  lease.release = null;
  release?.();
}

type ReconciliationRequest = {
  callback: () => void;
  openRevision: number;
  viewEpoch: number | null;
  capsEpoch: number | null;
  target: unknown | null;
  cancelled: boolean;
};

export class OverlayModuleImpl extends ModuleBase {
  private callbackDispatcher: ((callback: () => void) => void) | null = null;
  private readonly reconciliationRequests = new Set<ReconciliationRequest>();

  /** Runtime must invoke synchronously in its live callback scope, or throw. */
  setCallbackDispatcher(dispatch: (callback: () => void) => void): void {
    this.callbackDispatcher = dispatch;
  }

  afterViewReconciled(callback: () => void): () => void {
    this.sys?.ensureCallback('overlay.afterViewReconciled');
    if (!this.callbackDispatcher || !this.sys?.deferAfterCallback)
      throw new Error('[Overlay] runtime reconciliation callback dispatcher unavailable.');
    if (!this.isOpen() || this.protoPhase === 'unmounted') return () => {};
    const mounted = this.mountPhase === 'mounted';
    const revision = this.openRevision,
      viewEpoch = this.mountedEpoch,
      capsEpoch = this.caps.epoch;
    const target = mounted ? this.resolveHostElement() : null;
    if (
      mounted &&
      (!target ||
        revision !== this.openRevision ||
        viewEpoch !== this.mountedEpoch ||
        capsEpoch !== this.caps.epoch ||
        !this.isOpen() ||
        this.mountPhase !== 'mounted')
    )
      return () => {};
    const request: ReconciliationRequest = {
      callback,
      openRevision: this.openRevision,
      viewEpoch: mounted ? this.mountedEpoch : null,
      capsEpoch: mounted ? this.caps.epoch : null,
      target,
      cancelled: false,
    };
    this.reconciliationRequests.add(request);
    // Even a settled view gets a fresh after-callback pass. Registration never
    // synchronously invokes author code, and first mounting is not fake readiness.
    if (mounted && this.viewActive) this.reconcileViewResourcesAfterCallback();
    return () => {
      request.cancelled = true;
      this.reconciliationRequests.delete(request);
    };
  }

  private deliverReconciliationRequests(): void {
    const config = this.config,
      registration = this.registration;
    const requests = [...this.reconciliationRequests];
    completeOverlayResourceWork(
      requests.map((request) => () => {
        if (!this.reconciliationRequests.delete(request)) return;
        if (
          !this.isOpen() ||
          !this.viewActive ||
          this.mountPhase !== 'mounted' ||
          request.openRevision !== this.openRevision ||
          request.viewEpoch !== this.mountedEpoch ||
          request.capsEpoch !== this.caps.epoch
        )
          return;
        this.callbackDispatcher?.(() => {
          if (request.cancelled) return;
          // Resolver output can change without replacing its capability object.
          // Revalidate inside callback dispatch too: props work may have reentered.
          const target = this.resolveHostElement();
          if (
            this.config !== config ||
            this.registration !== registration ||
            target !== request.target ||
            !target ||
            !this.isOpen() ||
            !this.viewActive ||
            this.mountPhase !== 'mounted' ||
            request.openRevision !== this.openRevision ||
            request.viewEpoch !== this.mountedEpoch ||
            request.capsEpoch !== this.caps.epoch
          )
            return;
          request.cancelled = true;
          request.callback();
        });
      })
    );
  }

  private config: OverlayConfig = DEFAULT_CONFIG;
  private presenceBound = false;
  private dismissRequest: ((reason: OverlayDismissReason) => void) | null = null;
  private readonly warnings: string[] = [];
  private targetIssue: string | null = null;
  private readonly boundary: BoundaryHandle<any>;
  private openRevision = 0;
  private lastReason: OverlayReason | undefined = undefined;
  private viewReconciliationVersion = 0;
  private registration: OverlayRegistration = Object.freeze({
    trigger: null,
    anchor: null,
    content: null,
  });

  private readonly openState = createObservedHandle(false);
  private boundaryStackActive = false;
  private viewActive = false;
  private globalMount: OverlayGlobalMount | null = null;
  private modalLock: OverlayModal | null = null;
  private layerScheduler: OverlayLayerScheduler | null = null;
  private portalLease: HostResourceLease | null = null;
  private mountedEpoch = 0;
  private reconcilingView = false;
  private reconcileViewAgain = false;
  private anchorPart: AnatomyPartView | null = null;
  private readonly targetAlignment: OverlayTargetAlignment;
  private readonly sizeMatch: OverlaySizeMatch;
  private inputAnchor: import('@proto.ui/core').InputOriginAnchor | null = null;
  private layerLease: HostResourceLease | null = null;
  private modalLease: HostResourceLease | null = null;
  private readonly boundaryDisposers: Record<
    'trigger' | 'anchor' | 'content',
    (() => void) | null
  > = {
    trigger: null,
    anchor: null,
    content: null,
  };
  private readonly offBoundaryOutside: (() => void) | null;
  private escapeSamplingInstalled = false;
  private escapeScope: object | null = null;
  private leaveEscapeScope: (() => void) | null = null;
  private readonly escapeOwner = {};

  private syncBoundaryStack(newActivation = false): void {
    const active = this.protoPhase !== 'unmounted' && this.isOpen() && this.config.boundaryStack;
    // A controlled close may synchronously reopen before the old activation retires.
    if (active === this.boundaryStackActive && !(active && newActivation)) return;
    this.boundaryStackActive = active;
    this.boundary.setStackActive(active);
  }

  private syncEscapeCandidate(): void {
    const scope =
      this.protoPhase !== 'unmounted' &&
      this.isOpen() &&
      this.viewActive &&
      this.mountPhase === 'mounted' &&
      this.config.closeOnEscape
        ? (this.eventPort.getGlobalInputScope?.() ?? null)
        : null;
    if (scope === this.escapeScope) return;
    this.leaveEscapeScope?.();
    this.escapeScope = scope;
    this.leaveEscapeScope = scope ? joinEscapeScope(scope, this.escapeOwner) : null;
  }

  constructor(
    caps: CapsVaultView,
    prototypeName: string,
    boundary: BoundaryHandle<any>,
    private readonly boundaryPort: BoundaryPort,
    private readonly eventPort: EventPort,
    private readonly anatomyPort: OverlayAnatomyPort,
    private readonly anchoredPosition: AnchoredPositionHandle,
    private readonly availableSpace: AvailableSpaceHandle | null = null
  ) {
    super(caps, prototypeName);
    this.targetAlignment = new OverlayTargetAlignment(anatomyPort, boundaryPort, () => {
      if (this.viewActive) this.reconcileViewResourcesAfterCallback();
    });
    this.sizeMatch = new OverlaySizeMatch(anatomyPort, boundaryPort, () => {
      if (this.viewActive) this.reconcileViewResourcesAfterCallback();
    });
    this.boundary = boundary;
    this.refreshHostCaps();
    this.offBoundaryOutside = this.boundary.subscribeOutside((event) => {
      if (!this.isOpen()) return;
      if (event.observation === 'focus.move') {
        if (this.config.closeOnFocusOutside) this.dismiss('focus.outside');
        return;
      }
      if (!this.config.closeOnOutsidePress) return;
      this.dismiss('outside.press');
    });
  }

  private dismiss(reason: OverlayDismissReason): void {
    if (this.dismissRequest) this.dismissRequest(reason);
    else this.close(reason);
  }

  private installDismissSampling(): void {
    if (this.config.closeOnOutsidePress) {
      this.boundaryPort.observe('pointer.press');
    }
    if (this.config.closeOnFocusOutside) {
      this.boundaryPort.observe('focus.move');
    }
    if (this.config.closeOnEscape && !this.escapeSamplingInstalled) {
      this.escapeSamplingInstalled = true;
      this.eventPort.onGlobal('key.down', (event) => {
        if (!this.isOpen() || !this.config.closeOnEscape) return;
        if (event.key !== 'Escape') return;
        const input = this.eventPort.getInputContext?.(event);
        if (!input || this.escapeScope !== input.scope) return;
        if (!ownsEscapeSample(input.scope, input.sample, this.escapeOwner)) return;
        this.dismiss('escape');
      });
    }
  }

  protected override onCapsEpoch(_epoch: number): void {
    for (const request of this.reconciliationRequests)
      if (request.capsEpoch !== null && request.capsEpoch !== this.caps.epoch)
        this.reconciliationRequests.delete(request);
    this.refreshHostCaps();
    this.syncEscapeCandidate();
  }

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);
    if (phase !== 'unmounted') return;
    this.reconciliationRequests.clear();
    this.viewReconciliationVersion += 1;
    this.leaveEscapeScope?.();
    this.leaveEscapeScope = null;
    this.escapeScope = null;
    completeOverlayResourceWork([
      () => this.syncBoundaryStack(),
      () => this.teardownMountedViewSideEffects(),
      () => this.clearBoundaryRegistrations(),
      () => this.offBoundaryOutside?.(),
      () => this.targetAlignment.dispose(),
      () => this.sizeMatch.dispose(),
    ]);
  }

  override onMountPhase(phase: MountPhase, epoch: number): void {
    if (this.mountPhase !== phase || this.mountedEpoch !== epoch) {
      this.viewReconciliationVersion += 1;
    }
    super.onMountPhase(phase, epoch);
    this.mountedEpoch = epoch;
    this.syncEscapeCandidate();
    if (phase === 'unmounting' || phase === 'detached') {
      this.reconciliationRequests.clear();
      this.teardownMountedViewSideEffects();
      return;
    }
    if (phase === 'mounted') {
      for (const request of this.reconciliationRequests) {
        if (request.viewEpoch === null) {
          request.viewEpoch = epoch;
          request.capsEpoch = this.caps.epoch;
        } else if (request.viewEpoch !== epoch) this.reconciliationRequests.delete(request);
      }
      if (this.viewActive) this.syncViewSideEffects();
    }
  }

  private refreshHostCaps(): void {
    this.deferResourceReentry(() => this.refreshCurrentHostCaps());
  }

  private refreshCurrentHostCaps(): void {
    const epoch = this.caps.epoch;
    const globalMount = this.caps.has(OVERLAY_GLOBAL_MOUNT_CAP)
      ? this.caps.get(OVERLAY_GLOBAL_MOUNT_CAP)
      : null;
    const modalLock = this.caps.has(OVERLAY_MODAL_CAP) ? this.caps.get(OVERLAY_MODAL_CAP) : null;
    const layerScheduler = this.caps.has(OVERLAY_LAYER_SCHEDULER_CAP)
      ? this.caps.get(OVERLAY_LAYER_SCHEDULER_CAP)
      : null;
    // Release through the provider that acquired each resource before replacing it.
    completeOverlayResourceWork([
      () => {
        if (globalMount !== this.globalMount) this.unmountGlobalIfNeeded();
      },
      () => {
        if (epoch !== this.caps.epoch) return;
        if (modalLock !== this.modalLock) this.unlockModalIfNeeded();
      },
      () => {
        if (epoch !== this.caps.epoch) return;
        if (layerScheduler !== this.layerScheduler) this.clearLayer();
      },
      () => {
        if (epoch !== this.caps.epoch) return;
        this.globalMount = globalMount;
        this.modalLock = modalLock;
        this.layerScheduler = layerScheduler;
        if (this.viewActive) this.reconcileViewResourcesAfterCallback();
      },
    ]);
  }

  private resolveHostElement(): unknown | null {
    if (this.caps.has(OVERLAY_TARGET_HOST_CAP)) {
      const epoch = this.caps.epoch;
      const version = this.viewReconciliationVersion;
      const registration = this.registration;
      const host = this.caps.get(OVERLAY_TARGET_HOST_CAP);
      const candidate = this.registration.content ?? host.root();
      const resolved =
        candidate !== null && typeof candidate === 'object' ? host.resolve(candidate) : null;
      if (
        epoch !== this.caps.epoch ||
        version !== this.viewReconciliationVersion ||
        registration !== this.registration
      )
        return null;
      if (resolved !== null && typeof resolved === 'object') {
        this.targetIssue = null;
        return resolved;
      }
      this.targetIssue = '[Overlay] host target unavailable or foreign';
      return null;
    }
    // Compatibility for existing Web-only providers. A native peer has no
    // HTMLElement global; absence is not permission to accept a foreign token.
    const candidate =
      this.registration.content ??
      (this.caps.has(HOST_ELEMENT_CAP) ? this.caps.get(HOST_ELEMENT_CAP) : null);
    if (typeof HTMLElement !== 'undefined' && candidate instanceof HTMLElement) {
      this.targetIssue = null;
      return candidate;
    }
    this.targetIssue = '[Overlay] host target capability unavailable';
    return null;
  }

  private acquireLease(
    slot: 'portalLease' | 'layerLease' | 'modalLease',
    current: () => boolean,
    acquire: (lease: HostResourceLease) => void,
    target?: unknown,
    release: (() => void) | null = null
  ): void {
    const lease: HostResourceLease = { target, acquiring: true, revoked: false, release };
    this[slot] = lease;
    let acquired = false;
    try {
      acquire(lease);
      acquired = true;
    } finally {
      lease.acquiring = false;
      if (!acquired || lease.revoked || !current() || this[slot] !== lease) {
        if (this[slot] === lease) this[slot] = null;
        revokeHostResource(lease);
      }
    }
  }

  private releaseLease(slot: 'portalLease' | 'layerLease' | 'modalLease'): void {
    const lease = this[slot];
    this[slot] = null;
    if (lease) revokeHostResource(lease);
  }

  private mountGlobalIfNeeded(hostEl: unknown, current: () => boolean): void {
    const provider = this.globalMount;
    if (!this.config.portal || !provider || this.portalLease?.target === hostEl) return;
    this.unmountGlobalIfNeeded();
    if (!current()) return;
    this.acquireLease(
      'portalLease',
      current,
      () => provider.mount(hostEl),
      hostEl,
      () => provider.unmount(hostEl)
    );
  }

  private unmountGlobalIfNeeded(): void {
    this.releaseLease('portalLease');
  }

  private applyLayerIfNeeded(hostEl: unknown, current: () => boolean): void {
    const provider = this.layerScheduler;
    if (!provider || this.layerLease?.target === hostEl) return;
    this.clearLayer();
    if (!current()) return;
    this.acquireLease(
      'layerLease',
      current,
      (lease) => {
        lease.release = provider.attach(hostEl, {
          role: this.config.layerRole,
          offset: this.config.layerOffset,
          modal: this.config.modal,
          portal: this.config.portal,
          meta: this.config.meta,
        });
      },
      hostEl
    );
  }

  private clearLayer(): void {
    this.releaseLease('layerLease');
  }

  private lockModalIfNeeded(current: () => boolean): void {
    const provider = this.modalLock;
    if (!this.config.modal || !provider || this.modalLease || !current()) return;
    this.acquireLease(
      'modalLease',
      current,
      () => provider.lock(),
      undefined,
      () => provider.unlock()
    );
  }

  private unlockModalIfNeeded(): void {
    this.releaseLease('modalLease');
  }

  private currentViewGuard(): () => boolean {
    const version = this.viewReconciliationVersion;
    const epoch = this.caps.epoch;
    const mountedEpoch = this.mountedEpoch;
    return () =>
      version === this.viewReconciliationVersion &&
      epoch === this.caps.epoch &&
      mountedEpoch === this.mountedEpoch &&
      this.protoPhase !== 'unmounted' &&
      this.mountPhase === 'mounted' &&
      this.viewActive;
  }

  private syncViewSideEffects(): void {
    // Host callbacks can replace providers or detach/re-enter synchronously.
    // Finish retiring their in-flight lease before acquiring the next one.
    if (this.reconcilingView) {
      this.reconcileViewAgain = true;
      return;
    }
    this.reconcilingView = true;
    let completed = false;
    try {
      do {
        this.reconcileViewAgain = false;
        completed = this.syncCurrentViewSideEffects();
      } while (this.reconcileViewAgain && this.mountPhase === 'mounted' && this.viewActive);
    } catch (error) {
      this.reconciliationRequests.clear();
      throw error;
    } finally {
      this.reconcilingView = false;
    }
    if (completed) this.deliverReconciliationRequests();
    else this.reconciliationRequests.clear();
  }

  private syncCurrentViewSideEffects(): boolean {
    const validView = this.currentViewGuard();
    if (!validView()) return false;
    this.syncAnchorPartRegistration();
    if (!validView()) return false;
    this.targetAlignment.syncSurface();
    if (!validView()) return false;
    this.sizeMatch.syncSurface();
    if (!validView()) return false;
    const registration = this.registration;
    const config = this.config;
    const current = () =>
      validView() && registration === this.registration && config === this.config;
    const hostEl = this.resolveHostElement();
    if (!current()) return false;
    if (!hostEl) {
      this.teardownMountedViewSideEffects();
      return false;
    }
    for (const request of this.reconciliationRequests) {
      if (request.target === null) request.target = hostEl;
      else if (request.target !== hostEl) this.reconciliationRequests.delete(request);
    }
    this.mountGlobalIfNeeded(hostEl, current);
    if (!current()) return false;
    this.applyLayerIfNeeded(hostEl, current);
    if (!current()) return false;
    this.syncAnchoredPosition(hostEl, current);
    if (!current()) return false;
    this.lockModalIfNeeded(current);
    return current();
  }

  private deferResourceReentry(work: () => void): void {
    if (this.reconcilingView) {
      work();
      return;
    }
    this.reconcilingView = true;
    completeOverlayResourceWork([
      () => {
        try {
          work();
        } finally {
          this.reconcilingView = false;
        }
      },
      () => {
        if (this.reconcileViewAgain) this.syncViewSideEffects();
      },
    ]);
  }

  private deactivateViewSideEffects(): void {
    this.deferResourceReentry(() => {
      this.targetAlignment.clearPhysical();
      this.sizeMatch.clearPhysical();
      this.anchoredPosition.disconnect();
      this.availableSpace?.disconnect();
      this.unlockModalIfNeeded();
    });
  }

  private teardownMountedViewSideEffects(): void {
    this.deferResourceReentry(() => {
      completeOverlayResourceWork([
        () => this.clearLayer(),
        () => this.targetAlignment.clearPhysical(),
        () => this.sizeMatch.clearPhysical(),
        () => this.anchoredPosition.disconnect(),
        () => this.availableSpace?.disconnect(),
        () => this.unmountGlobalIfNeeded(),
        () => this.unlockModalIfNeeded(),
      ]);
    });
  }

  private setOpen(next: boolean, reason?: OverlayReason) {
    this.lastReason = reason;

    const wasOpen = this.openState.handle.get();
    if (Object.is(wasOpen, next)) {
      this.syncBoundaryStack();
      if (next && this.viewActive) this.syncViewSideEffects();
      return;
    }

    if (!next) {
      this.reconciliationRequests.clear();
      this.leaveEscapeScope?.();
      this.leaveEscapeScope = null;
      this.escapeScope = null;
    }
    const revision = ++this.openRevision;
    this.openState.set(next, reason);
    if (revision !== this.openRevision) return;
    this.syncEscapeCandidate();
    this.syncBoundaryStack(next);
  }

  markPresenceBound(): void {
    this.presenceBound = true;
  }

  hasPresenceBinding(): boolean {
    return this.presenceBound;
  }

  setViewActive(active: boolean): void {
    if (Object.is(this.viewActive, active)) {
      return;
    }

    this.viewActive = active;
    if (!active) this.reconciliationRequests.clear();
    this.syncEscapeCandidate();
    this.viewReconciliationVersion += 1;
    if (active) {
      if (this.mountPhase === 'mounted') this.reconcileViewResourcesAfterCallback();
      return;
    }
    this.deactivateViewSideEffects();
  }

  reconcileViewResourcesAfterCallback(): void {
    if (!this.viewActive) return;
    const version = this.viewReconciliationVersion;
    const reconcile = () => {
      if (!this.viewActive || version !== this.viewReconciliationVersion) return;
      this.syncViewSideEffects();
    };
    if (this.sys.deferAfterCallback) {
      this.sys.deferAfterCallback(reconcile);
      return;
    }
    reconcile();
  }

  private replaceRegistration(next: Partial<OverlayRegistration>) {
    const prev = this.registration;
    if (next.content !== undefined && prev.content !== null && next.content !== prev.content) {
      for (const request of this.reconciliationRequests)
        if (request.target !== null) this.reconciliationRequests.delete(request);
    }
    this.registration = Object.freeze({
      trigger: typeof next.trigger === 'undefined' ? this.registration.trigger : next.trigger,
      anchor: typeof next.anchor === 'undefined' ? this.registration.anchor : next.anchor,
      content: typeof next.content === 'undefined' ? this.registration.content : next.content,
    });
    this.syncBoundaryRegistration('trigger', prev.trigger, this.registration.trigger);
    this.syncBoundaryRegistration('anchor', prev.anchor, this.registration.anchor);
    this.syncBoundaryRegistration('content', prev.content, this.registration.content);
  }

  private syncBoundaryRegistration(
    role: 'trigger' | 'anchor' | 'content',
    prevTarget: unknown,
    nextTarget: unknown
  ) {
    if (role === 'content' && (this.targetAlignment.hasBinding() || this.sizeMatch.hasBinding())) {
      this.boundaryDisposers.content?.();
      this.boundaryDisposers.content = null;
      return;
    }
    if (Object.is(prevTarget, nextTarget)) return;
    this.boundaryDisposers[role]?.();
    this.boundaryDisposers[role] = null;
    if (typeof nextTarget === 'undefined' || nextTarget === null) return;
    this.boundaryDisposers[role] = this.boundary.registerRegion(nextTarget, { role });
  }

  private clearBoundaryRegistrations(): void {
    for (const role of ['trigger', 'anchor', 'content'] as const) {
      this.boundaryDisposers[role]?.();
      this.boundaryDisposers[role] = null;
    }
  }

  private patchValue<K extends keyof OverlayConfig>(field: K, value: OverlayConfigPatch[K]): void {
    if (typeof value === 'undefined') return;
    pushOverrideWarning(this.warnings, 'Overlay', String(field), this.config[field], value);
    this.config = Object.freeze({
      ...this.config,
      [field]: value,
    }) as OverlayConfig;
  }

  configure(patch: OverlayConfigPatch): void {
    this.ensureSetup('overlay.configure');

    const layout = patch.availableLayout ?? this.config.availableLayout;
    const hasAvailableSpace = patch.availableSpace ?? this.config.availableSpace;
    if (layout && !hasAvailableSpace)
      throw new Error('[Overlay] availableLayout requires availableSpace.');
    if (patch.availableLayout !== undefined) {
      if (!this.availableSpace?.bindLayout)
        throw new Error('[Overlay] available layout capability unavailable.');
      this.availableSpace.bindLayout(patch.availableLayout);
    }

    for (let index = 0; index < CONFIG_PATCH_FIELDS.length; index++) {
      const field = CONFIG_PATCH_FIELDS[index]!;
      this.patchValue(field, patch[field]);
    }

    if (typeof patch.meta !== 'undefined') {
      this.config = Object.freeze({
        ...this.config,
        meta: mergeMeta(this.config.meta, patch.meta),
      });
    }

    this.installDismissSampling();

    if (this.config.defaultOpen) {
      this.setOpen(true, 'programmatic');
    }
    this.syncBoundaryStack();
  }

  updatePosition(patch: OverlayPositionPatch): void {
    const next = { ...this.config };
    for (const field of [
      'placement',
      'align',
      'sideOffset',
      'alignOffset',
      'strategy',
      'avoidCollisions',
      'collisionBoundary',
      'collisionPadding',
      'excludeAnchorTranslation',
      'overAnchor',
      'x',
      'y',
      'anchorWidth',
      'anchorHeight',
      'arrowWidth',
      'arrowHeight',
      'arrowRadius',
      'arrowPadding',
    ] as const) {
      const value = patch[field];
      if (value !== undefined) (next as Record<string, unknown>)[field] = value;
    }
    this.config = Object.freeze(next);
    if (this.viewActive) this.reconcileViewResourcesAfterCallback();
  }

  setAvailableLayout(layout: AvailableLayoutFrame): void {
    if (!this.config.availableSpace)
      throw new Error('[Overlay] availableLayout requires availableSpace.');
    if (!this.availableSpace?.setLayout)
      throw new Error('[Overlay] available layout capability unavailable.');
    this.availableSpace.setLayout(layout);
  }

  setPortal(portal: boolean): void {
    if (portal === this.config.portal) return;
    this.config = Object.freeze({ ...this.config, portal });
    if (!this.viewActive) return;
    // The layer was attached for its old place.
    this.clearLayer();
    if (!portal) this.unmountGlobalIfNeeded();
    this.reconcileViewResourcesAfterCallback();
  }

  open(reason?: OverlayReason): void {
    this.setOpen(true, reason);
  }

  close(reason?: OverlayReason): void {
    this.setOpen(false, reason);
  }

  toggle(reason?: OverlayReason): void {
    this.setOpen(!this.openState.handle.get(), reason);
  }

  isOpen(): boolean {
    return this.openState.handle.get();
  }

  getConfig(): OverlayConfig {
    return this.config;
  }

  getWarnings(): readonly string[] {
    return Object.freeze([...this.warnings, ...(this.targetIssue ? [this.targetIssue] : [])]);
  }

  getLastReason(): OverlayReason | undefined {
    return this.lastReason;
  }

  getRegistration(): OverlayRegistration {
    return this.registration;
  }

  getPositionSnapshot(): AnchoredPositionSnapshot | null {
    return this.anchoredPosition.getSnapshot();
  }

  private resolveAnchorTarget(): unknown | null {
    if (this.anchorPart) {
      const target = this.anatomyPort.resolvePartTarget(this.anchorPart);
      if (target) return target;
    }
    return this.registration.anchor ?? this.registration.trigger;
  }

  private syncAnchorPartRegistration(): void {
    if (!this.anchorPart) return;
    const target = this.anatomyPort.resolvePartTarget(this.anchorPart);
    this.replaceRegistration({ anchor: target ?? null });
  }

  private syncAnchoredPosition(availableTarget: unknown, current: () => boolean): void {
    if (!current()) return;
    if (
      this.config.availableSpace &&
      this.viewActive &&
      this.mountPhase === 'mounted' &&
      availableTarget
    ) {
      this.availableSpace?.connect({ target: availableTarget, boundary: 'root-content' });
    } else this.availableSpace?.disconnect();
    if (!current()) return;
    if (!this.config.anchored || !this.viewActive || this.mountPhase !== 'mounted') {
      this.anchoredPosition.disconnect();
      return;
    }
    const alignment = this.targetAlignment.resolve();
    const point = this.config.x !== undefined && this.config.y !== undefined;
    const anchor =
      this.inputAnchor ??
      this.resolveAnchorTarget() ??
      alignment?.targetAlignment.blockReference ??
      (point ? availableTarget : undefined);
    if (!current()) return;
    const openRevision = this.openRevision;
    const sizing = this.sizeMatch.resolve(anchor);
    const currentSizing = () => current() && this.isOpen() && openRevision === this.openRevision;
    if (!current() || (sizing && !currentSizing())) return;
    const floating = sizing ? sizing.floating : availableTarget;
    if (!anchor || !floating) {
      this.anchoredPosition.disconnect();
      if (currentSizing())
        sizing?.onSizeMatch({ status: 'pending-target', reason: 'missing-target' });
      if (currentSizing())
        alignment?.onAlignment({ status: 'pending-target', reason: 'missing-target' });
      return;
    }
    if (!current()) return;
    this.anchoredPosition.connect({
      anchor,
      floating,
      ...(alignment ?? {}),
      ...(sizing
        ? {
            sizeMatch: sizing.sizeMatch,
            onSizeMatch: (status: import('@proto.ui/core').TargetAlignmentStatus) => {
              if (currentSizing()) sizing.onSizeMatch(status);
            },
          }
        : {}),
      config: {
        side: this.config.placement,
        align: this.config.align,
        sideOffset: this.config.sideOffset,
        alignOffset: this.config.alignOffset,
        strategy: this.config.strategy,
        avoidCollisions: this.config.avoidCollisions,
        collisionBoundary: this.config.collisionBoundary,
        collisionPadding: this.config.collisionPadding,
        excludeAnchorTranslation: this.config.excludeAnchorTranslation,
        overAnchor: this.config.overAnchor,
        ...(this.config.arrowWidth && this.config.arrowHeight
          ? {
              arrowWidth: this.config.arrowWidth,
              arrowHeight: this.config.arrowHeight,
              arrowRadius: this.config.arrowRadius,
              arrowPadding: this.config.arrowPadding,
            }
          : {}),
        ...(point
          ? {
              x: this.config.x,
              y: this.config.y,
              anchorWidth: this.config.anchorWidth,
              anchorHeight: this.config.anchorHeight,
            }
          : {}),
      },
    });
  }

  registerTrigger(target: unknown): void {
    this.replaceRegistration({ trigger: target });
    if (this.viewActive) this.reconcileViewResourcesAfterCallback();
  }

  registerAnchor(target: unknown): void {
    this.anchorPart = null;
    this.replaceRegistration({ anchor: target });
    if (this.viewActive) this.reconcileViewResourcesAfterCallback();
  }

  registerInputAnchor(anchor: import('@proto.ui/core').InputOriginAnchor | null): void {
    if (this.inputAnchor === anchor) return;
    this.inputAnchor = anchor;
    if (this.viewActive) this.reconcileViewResourcesAfterCallback();
  }

  registerAnchorPart(part: AnatomyPartView): void {
    this.anchorPart = part;
    this.syncAnchorPartRegistration();
    if (this.viewActive) this.reconcileViewResourcesAfterCallback();
  }

  private registerSurfaceBinding(name: string, hasBinding: boolean, apply: () => void): void {
    this.sys?.ensureRuntime(name);
    if (this.protoPhase === 'unmounted') return;
    apply();
    this.boundaryDisposers.content?.();
    this.boundaryDisposers.content = null;
    if (!hasBinding) this.syncBoundaryRegistration('content', null, this.registration.content);
    if (this.viewActive) this.reconcileViewResourcesAfterCallback();
  }

  registerTargetAlignment(
    binding: import('@proto.ui/core').OverlayTargetAlignmentBinding | null
  ): void {
    this.registerSurfaceBinding('overlay.registerTargetAlignment', Boolean(binding), () => {
      if (binding) this.sizeMatch.set(null);
      this.targetAlignment.set(binding);
    });
  }

  registerSizeMatch(binding: import('@proto.ui/core').OverlaySizeMatchBinding | null): void {
    this.registerSurfaceBinding('overlay.registerSizeMatch', Boolean(binding), () => {
      if (binding) this.targetAlignment.set(null);
      this.sizeMatch.set(binding);
    });
  }

  registerContent(target: unknown): void {
    this.replaceRegistration({ content: target });

    if (!this.viewActive) return;
    this.reconcileViewResourcesAfterCallback();
  }

  readonly handle: OverlayModuleHandle<any> = {
    open: this.openState.handle,
    isOpen: () => this.isOpen(),
    afterViewReconciled: (callback) => this.afterViewReconciled(callback),
    openOverlay: (reason?: OverlayReason) => this.open(reason),
    close: (reason?: OverlayReason) => this.close(reason),
    toggle: (reason?: OverlayReason) => this.toggle(reason),
    configure: (patch: OverlayConfigPatch) => this.configure(patch),
    requestDismiss: (request) => {
      this.ensureSetup('overlay.requestDismiss');
      this.dismissRequest = request;
    },
    updatePosition: (patch: OverlayPositionPatch) => this.updatePosition(patch),
    setPortal: (portal: boolean) => this.setPortal(portal),
    setAvailableLayout: (layout) => this.setAvailableLayout(layout),
    registerTrigger: (target: unknown) => this.registerTrigger(target),
    registerAnchor: (target: unknown) => this.registerAnchor(target),
    registerInputAnchor: (anchor) => this.registerInputAnchor(anchor),
    registerAnchorPart: (part: AnatomyPartView) => this.registerAnchorPart(part),
    registerContent: (target: unknown) => this.registerContent(target),
    registerTargetAlignment: (binding) => this.registerTargetAlignment(binding),
    registerSizeMatch: (binding) => this.registerSizeMatch(binding),
    getPositionSnapshot: () => this.getPositionSnapshot(),
  };
}
