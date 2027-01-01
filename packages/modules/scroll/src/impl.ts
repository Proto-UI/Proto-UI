import { runAllSteps } from '@proto.ui/core/internal';
import type {
  AnatomyPartView,
  MountPhase,
  OwnedStateHandle,
  ProtoPhase,
  ScrollComposedChromeBinding,
  ScrollAxes,
  ScrollAxis,
  ScrollAxisFactsHandle,
  ScrollAxisSnapshot,
  ScrollEndFollowRequestStatus,
  ScrollEndFollowState,
  ScrollProjectionPreference,
  ScrollResolvedProjection,
  ScrollSurfaceConfig,
  ScrollSurfaceConfigPatch,
  ScrollSurfaceHandle,
  ScrollSurfacePositionRequest,
  ScrollSurfaceRequest,
  ScrollSurfaceRequestOutcome,
  ScrollSurfaceRevealRequest,
  ScrollSurfaceSnapshot,
  Unsubscribe,
} from '@proto.ui/core';
import { ModuleBase, type ModuleFactoryArgs } from '@proto.ui/module-base';
import type { AnatomyPort } from '@proto.ui/module-anatomy';
import type { ContextPort } from '@proto.ui/module-context';
import type { StateFacade, StatePort } from '@proto.ui/module-state';
import type { PropsBaseType } from '@proto.ui/types';
import {
  SCROLL_SURFACE_HOST_CAP,
  type ScrollComposedChromeHostBinding,
  type ScrollSurfaceHost,
  type ScrollSurfaceHostAttachment,
  type ScrollSurfaceHostLease,
} from './caps';
import { resolveScrollProjection } from './projection';

const EMPTY_AXIS: ScrollAxisSnapshot = Object.freeze({
  position: 0,
  visibleRatio: 1,
  canScrollBefore: false,
  canScrollAfter: false,
  atEnd: true,
});

const END_FOLLOW_OFF = Object.freeze({ mode: 'off' as const });
const ANCHOR_OFF = Object.freeze({ mode: 'off' as const });
type LeaseCommand = ScrollSurfacePositionRequest | Readonly<{ kind: 'pause-following' }>;
type AxisOwnedHandles = Readonly<{
  position: OwnedStateHandle<number>;
  visibleRatio: OwnedStateHandle<number>;
  canScrollBefore: OwnedStateHandle<boolean>;
  canScrollAfter: OwnedStateHandle<boolean>;
  atEnd: OwnedStateHandle<boolean>;
}>;

const DEFAULT_CONFIG: ScrollSurfaceConfig = Object.freeze({
  axes: 'both',
  projection: 'auto',
  endFollow: END_FOLLOW_OFF,
  anchor: ANCHOR_OFF,
});

const clampRatio = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

export class ScrollModuleImpl extends ModuleBase {
  private config: ScrollSurfaceConfig = DEFAULT_CONFIG;
  private declared = false;
  private composedChromeBinding: ScrollComposedChromeBinding | null = null;
  private offAnatomyOrder: Unsubscribe | null = null;
  private offAnatomyTargets: Unsubscribe | null = null;
  private lease: ScrollSurfaceHostLease | null = null;
  private resolvedProjection: Exclude<ScrollResolvedProjection, 'unresolved'> | null = null;
  private mounted = false;
  private disposed = false;
  private availabilitySession: {
    host: ScrollSurfaceHost;
    installing: boolean;
    off: Unsubscribe | null;
  } | null = null;
  private currentBinding: object | null = null;
  private acquiringEpoch: number | null = null;
  private retirementDepth = 0;
  private refreshAfterRetirement = false;
  private leaseEpoch = 0;
  private snapshotEpoch = 0;
  /** A move that was asked for before the surface was there. Another axis drops it. */
  private waiting: { position: number; behavior: 'smooth' | 'instant' } | null = null;
  /** Whether the surface is not to follow its end once it is there. */
  private waitingPause = false;
  private retired = false;
  private attachingLease: { epoch: number; requests: LeaseCommand[] } | null = null;

  private readonly axesOwned: OwnedStateHandle<ScrollAxes>;
  private readonly scrollingOwned: OwnedStateHandle<boolean>;
  private readonly projectionOwned: OwnedStateHandle<ScrollResolvedProjection>;
  private readonly endFollowStateOwned: OwnedStateHandle<ScrollEndFollowState>;
  private readonly endFollowRequestStatusOwned: OwnedStateHandle<ScrollEndFollowRequestStatus>;
  private readonly horizontalOwned: AxisOwnedHandles;
  private readonly verticalOwned: AxisOwnedHandles;

  private readonly handle: ScrollSurfaceHandle<PropsBaseType>;

  constructor(
    caps: ModuleFactoryArgs['caps'],
    prototypeName: string,
    private readonly statePort: StatePort,
    stateFacade: StateFacade,
    private readonly anatomyPort: AnatomyPort,
    private readonly contextPort: ContextPort
  ) {
    super(caps, prototypeName);
    this.axesOwned = stateFacade.enum('@scroll/axes', 'both', {
      options: ['horizontal', 'vertical', 'both'] as const,
    });
    this.scrollingOwned = stateFacade.bool('@scroll/scrolling', false);
    this.projectionOwned = stateFacade.enum('@scroll/projection', 'unresolved', {
      options: ['unresolved', 'system', 'composed'] as const,
    });
    this.endFollowStateOwned = stateFacade.enum('@scroll/endFollowState', 'off', {
      options: ['off', 'pending', 'following', 'paused'] as const,
    });
    this.endFollowRequestStatusOwned = stateFacade.enum('@scroll/endFollowRequestStatus', 'idle', {
      options: ['idle', 'pending', 'applied', 'rejected'] as const,
    });
    this.horizontalOwned = this.createAxis(stateFacade, 'horizontal');
    this.verticalOwned = this.createAxis(stateFacade, 'vertical');

    this.handle = {
      axes: this.observed(this.axesOwned),
      horizontal: this.observeAxis(this.horizontalOwned),
      vertical: this.observeAxis(this.verticalOwned),
      scrolling: this.observed(this.scrollingOwned),
      projection: this.observed(this.projectionOwned),
      endFollow: {
        state: this.observed(this.endFollowStateOwned),
        requestStatus: this.observed(this.endFollowRequestStatusOwned),
      },
      configure: (patch) => this.configure(patch),
      sync: (patch) => this.sync(patch),
      bindComposedChrome: (binding) => this.bindComposedChrome(binding),
      request: (request) => this.request(request),
      pauseFollowing: () => this.pauseFollowing(),
      getSnapshot: () => this.getSnapshot(),
    };
  }

  private createRatio(stateFacade: StateFacade, semantic: string, value: number) {
    return stateFacade.numberRange(semantic, value, { min: 0, max: 1, clamp: true });
  }

  private createAxis(stateFacade: StateFacade, axis: ScrollAxis): AxisOwnedHandles {
    return {
      position: this.createRatio(stateFacade, `@scroll/${axis}Position`, 0),
      visibleRatio: this.createRatio(stateFacade, `@scroll/${axis}VisibleRatio`, 1),
      canScrollBefore: stateFacade.bool(`@scroll/${axis}CanScrollBefore`, false),
      canScrollAfter: stateFacade.bool(`@scroll/${axis}CanScrollAfter`, false),
      atEnd: stateFacade.bool(`@scroll/${axis}AtEnd`, true),
    };
  }

  private observed<V>(handle: OwnedStateHandle<V>) {
    return this.statePort.createObservedHandle(handle) as never;
  }

  private observeAxis(axis: AxisOwnedHandles): ScrollAxisFactsHandle {
    return {
      position: this.observed(axis.position),
      visibleRatio: this.observed(axis.visibleRatio),
      canScrollBefore: this.observed(axis.canScrollBefore),
      canScrollAfter: this.observed(axis.canScrollAfter),
      atEnd: this.observed(axis.atEnd),
    };
  }

  private readAxis(axis: AxisOwnedHandles): ScrollAxisSnapshot {
    return Object.freeze({
      position: axis.position.get(),
      visibleRatio: axis.visibleRatio.get(),
      canScrollBefore: axis.canScrollBefore.get(),
      canScrollAfter: axis.canScrollAfter.get(),
      atEnd: axis.atEnd.get(),
    });
  }

  getSurface<P extends PropsBaseType = PropsBaseType>(): ScrollSurfaceHandle<P> {
    this.declared = true;
    if (this.mounted && !this.disposed) this.attach();
    return this.handle as ScrollSurfaceHandle<P>;
  }

  configure(patch: ScrollSurfaceConfigPatch): void {
    this.ensureSetup('asScrollSurface().configure');
    this.config = Object.freeze({
      ...this.config,
      ...patch,
      requireProjection:
        typeof patch.requireProjection === 'undefined'
          ? this.config.requireProjection
          : patch.requireProjection,
      endFollow:
        typeof patch.endFollow === 'undefined'
          ? this.config.endFollow
          : patch.endFollow.mode === 'while-at-end'
            ? Object.freeze({ mode: 'while-at-end', axis: patch.endFollow.axis })
            : END_FOLLOW_OFF,
      anchor:
        typeof patch.anchor === 'undefined'
          ? this.config.anchor
          : patch.anchor.mode === 'preserve-visible'
            ? Object.freeze({ mode: 'preserve-visible', axis: patch.anchor.axis })
            : ANCHOR_OFF,
    });
    this.set(this.axesOwned, this.config.axes);
  }

  bindComposedChrome(binding: ScrollComposedChromeBinding): void {
    this.ensureSetup('asScrollSurface().bindComposedChrome');
    if (this.composedChromeBinding && this.composedChromeBinding !== binding) {
      throw new Error('[Scroll] composed chrome may be bound only once per logical surface.');
    }
    this.composedChromeBinding = binding;
    if (!this.offAnatomyOrder) {
      const refresh = () => this.refreshAttachment();
      this.offAnatomyOrder = this.anatomyPort.subscribeOrder(binding.anatomy, refresh);
      this.offAnatomyTargets = this.anatomyPort.subscribeTargets(binding.anatomy, refresh);
    }
  }

  sync(patch: Readonly<{ axes?: ScrollAxes }>): void {
    if (!this.sys) throw new Error('[Scroll] sync requires callback scope.');
    this.sys.ensureCallback('asScrollSurface().sync');
    this.sys.ensureNotDisposed('asScrollSurface().sync');
    const axes = patch.axes ?? this.config.axes;
    if (!['horizontal', 'vertical', 'both'].includes(axes))
      throw new Error('[Scroll] sync axes must be horizontal, vertical or both.');
    if (axes === this.config.axes) return;
    this.config = Object.freeze({ ...this.config, axes });
    this.snapshotEpoch++;
    this.refreshAttachment();
  }

  /** One axis, which a handle can still change before the surface is there. */
  declareAxis(
    mode: unknown,
    preserveAnchor: boolean,
    followsEnd: boolean,
    projection: ScrollProjectionPreference = 'system'
  ): void {
    const axes = mode === 'horizontal' ? mode : 'vertical';
    this.configure({
      axes,
      projection,
      anchor: preserveAnchor ? { mode: 'preserve-visible', axis: axes } : ANCHOR_OFF,
      ...(followsEnd ? { endFollow: { mode: 'while-at-end', axis: axes } } : {}),
    });
  }

  followAxis(axes: ScrollAxis, preserveAnchor: boolean): void {
    const axisChanged = axes !== this.config.axes;
    if (!axisChanged && preserveAnchor === (this.config.anchor?.mode === 'preserve-visible'))
      return;
    if (axisChanged) this.waiting = null;
    this.config = Object.freeze({
      ...this.config,
      axes,
      anchor: preserveAnchor
        ? Object.freeze({ mode: 'preserve-visible' as const, axis: axes })
        : ANCHOR_OFF,
    });
    this.snapshotEpoch++;
    this.refreshAttachment();
  }

  /** The last call wins, along the axis of that moment. */
  moveTo(axis: ScrollAxis, position: number, smooth: boolean): void {
    if (this.retired || this.disposed) return;
    this.followAxis(axis, this.config.anchor?.mode === 'preserve-visible');
    const move = {
      position: clampRatio(position),
      behavior: smooth ? 'smooth' : 'instant',
    } as const;
    const { kind } = this.request({ kind: 'to', axis, ...move });
    this.waiting = kind === 'rejected' ? move : null;
  }

  /** Before the surface is there it is about to go to its end, unless something else waits. */
  toEnd(): void {
    if (this.retired || this.disposed) return;
    this.waiting = null;
    this.waitingPause = false;
    this.request({ kind: 'to-end', axis: this.config.axes as ScrollAxis });
  }

  pauseLater(): void {
    if (this.retired || this.disposed) return;
    this.waitingPause = this.pauseFollowing().kind === 'rejected';
  }

  private refreshAttachment(): void {
    if (
      this.mounted &&
      this.lease &&
      (!this.availabilitySession || this.bindingIsCurrent(this.leaseEpoch, this.currentBinding))
    )
      this.lease.update(this.createHostAttachment());
  }

  request(request: ScrollSurfaceRequest): ScrollSurfaceRequestOutcome {
    if (!this.declared) return { kind: 'rejected', reason: 'not-declared' };
    if (!this.mounted) return { kind: 'rejected', reason: 'not-mounted' };
    const epoch = this.leaseEpoch;
    if (this.availabilitySession && !this.bindingIsCurrent(epoch, this.currentBinding)) {
      if (epoch === this.leaseEpoch && request.kind === 'to-end')
        this.set(this.endFollowRequestStatusOwned, 'rejected');
      return { kind: 'rejected', reason: 'unavailable' };
    }
    if (request.kind === 'reveal') return this.reveal(request, epoch);
    const normalized =
      request.kind === 'to' || request.kind === 'control-drag'
        ? { ...request, position: clampRatio(request.position) }
        : request;
    if (this.attachingLease?.epoch === this.leaseEpoch) {
      this.attachingLease.requests.push(normalized);
      return { kind: 'queued' };
    }
    if (!this.lease) {
      if (normalized.kind === 'to-end') {
        this.set(this.endFollowRequestStatusOwned, 'rejected');
      }
      return { kind: 'rejected', reason: 'unavailable' };
    }
    this.lease.request(normalized);
    return { kind: 'dispatched' };
  }

  pauseFollowing(): ScrollSurfaceRequestOutcome {
    if (!this.declared) return { kind: 'rejected', reason: 'not-declared' };
    if (!this.mounted) return { kind: 'rejected', reason: 'not-mounted' };
    if (
      this.config.endFollow.mode === 'off' ||
      (this.config.axes !== 'both' && this.config.axes !== this.config.endFollow.axis) ||
      (this.availabilitySession && !this.bindingIsCurrent(this.leaseEpoch, this.currentBinding))
    )
      return { kind: 'rejected', reason: 'unavailable' };
    // Initial fact watchers may pause before attach returns. Preserve their
    // order alongside end requests and retire them with the same lease epoch.
    if (this.attachingLease?.epoch === this.leaseEpoch) {
      this.attachingLease.requests.push({ kind: 'pause-following' });
      return { kind: 'queued' };
    }
    return this.lease?.pauseFollowing?.()
      ? { kind: 'dispatched' }
      : { kind: 'rejected', reason: 'unavailable' };
  }

  private reveal(request: ScrollSurfaceRevealRequest, epoch: number): ScrollSurfaceRequestOutcome {
    const rejected = { kind: 'rejected', reason: 'unavailable' } as const;
    const { axis, family, part } = request;
    const lease = this.lease;
    const reveal = lease?.reveal;
    if (
      axis !== 'vertical' ||
      this.config.axes === 'horizontal' ||
      !lease ||
      !reveal ||
      this.attachingLease
    )
      return rejected;
    const binding = this.currentBinding;
    const currentLease = () =>
      this.mounted &&
      this.leaseEpoch === epoch &&
      this.lease === lease &&
      (!this.availabilitySession || this.bindingIsCurrent(epoch, binding));
    const currentPart = () => {
      if (!currentLease()) return false;
      const role = this.anatomyPort.resolveSelfRole(family);
      if (!role || !currentLease()) return false;
      const self = this.anatomyPort.resolveSelfInstance();
      const ancestor = this.anatomyPort.resolveAncestorInstance(family, part, role);
      return ancestor === self && this.anatomyPort.isCurrentPart(family, part) && currentLease();
    };
    if (!currentPart()) return rejected;
    const target = this.anatomyPort.resolvePartTarget(part);
    if (target === null) return rejected;
    // The host rechecks this after measurement, so a retired logical claim
    // cannot retain authority merely because its old DOM node still exists.
    const currentTarget = () =>
      currentPart() && this.anatomyPort.resolvePartTarget(part) === target && currentPart();
    if (!currentTarget()) return rejected;
    return reveal.call(lease, target, axis, currentTarget) && currentTarget()
      ? { kind: 'dispatched' }
      : rejected;
  }

  getConfig(): ScrollSurfaceConfig {
    return this.config;
  }

  getSnapshot(): ScrollSurfaceSnapshot {
    return Object.freeze({
      axes: this.axesOwned.get(),
      horizontal: this.readAxis(this.horizontalOwned),
      vertical: this.readAxis(this.verticalOwned),
      scrolling: this.scrollingOwned.get(),
      projection: this.projectionOwned.get(),
      endFollow: Object.freeze({
        state: this.endFollowStateOwned.get(),
        requestStatus: this.endFollowRequestStatusOwned.get(),
      }),
    });
  }

  protected override onCapsEpoch(): void {
    if (this.mounted && this.declared && !this.disposed) this.attach();
  }

  override onMountPhase(phase: MountPhase, epoch: number): void {
    super.onMountPhase(phase, epoch);
    if (this.disposed) return;
    this.mounted = phase === 'mounted';
    if (phase === 'mounted') {
      this.retired = false;
      if (this.declared) this.attach();
      return;
    }
    if (phase === 'detached') {
      this.retired = true;
      this.waiting = null;
      this.waitingPause = false;
      this.disconnect();
    }
  }

  override onProtoPhase(phase: ProtoPhase): void {
    super.onProtoPhase(phase);
    if (phase === 'unmounted' && !this.disposed) this.teardown(false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.teardown(true);
  }

  private teardown(terminal: boolean): void {
    this.mounted = false;
    this.retired = true;
    this.waiting = null;
    this.waitingPause = false;
    const order = this.offAnatomyOrder;
    const targets = this.offAnatomyTargets;
    this.offAnatomyOrder = null;
    this.offAnatomyTargets = null;
    runAllSteps([() => this.disconnect(terminal), () => order?.(), () => targets?.()]);
  }

  private getHost(): ScrollSurfaceHost | null {
    return this.caps.has(SCROLL_SURFACE_HOST_CAP) ? this.caps.get(SCROLL_SURFACE_HOST_CAP) : null;
  }

  private attach(): void {
    if (this.disposed) return;
    if (this.retirementDepth) {
      this.deferUntilRetired();
      return;
    }
    const host = this.getHost();
    if (host?.availability) {
      if (this.availabilitySession?.host === host) {
        if (!this.availabilitySession.installing) this.refreshAvailability();
        return;
      }
      this.disconnect();
      if (!this.mounted || this.getHost() !== host || this.availabilitySession) return;
      const session = { host, installing: true, off: null as Unsubscribe | null };
      this.availabilitySession = session;
      try {
        const off = host.availability.subscribe(() => {
          if (this.availabilitySession === session && !session.installing)
            this.refreshAvailability();
        });
        session.installing = false;
        if (this.availabilitySession !== session || !this.mounted) {
          off();
          return;
        }
        session.off = off;
      } catch (error) {
        if (this.availabilitySession === session) {
          try {
            this.disconnect();
          } catch {
            /* Keep the acquisition failure. */
          }
        }
        throw error;
      }
      this.refreshAvailability();
      return;
    }
    if (this.availabilitySession) {
      this.disconnect();
      if (this.getHost() !== host || this.availabilitySession || this.lease) return;
    }
    if (this.mounted) this.attachStatic();
  }

  private bindingIsCurrent(epoch: number, binding: object | null): boolean {
    const session = this.availabilitySession;
    if (!binding || !session || epoch !== this.leaseEpoch || !this.mounted) return false;
    const value = session.host.availability!.get();
    return (
      this.availabilitySession === session &&
      epoch === this.leaseEpoch &&
      this.mounted &&
      value.kind === 'available' &&
      value.binding === binding
    );
  }

  private resetFacts(epoch: number, rejectPending: boolean): void {
    const previousStatus = this.endFollowRequestStatusOwned.get();
    const write =
      <V>(handle: OwnedStateHandle<V>, value: V) =>
      () => {
        if (epoch === this.leaseEpoch) this.set(handle, value);
      };
    runAllSteps([
      write(this.projectionOwned, 'unresolved'),
      write(this.scrollingOwned, false),
      write(this.endFollowStateOwned, 'off'),
      write(
        this.endFollowRequestStatusOwned,
        rejectPending && (previousStatus === 'pending' || previousStatus === 'rejected')
          ? 'rejected'
          : 'idle'
      ),
    ]);
  }

  private refreshAvailability(): void {
    if (this.retirementDepth) {
      this.deferUntilRetired();
      return;
    }
    const session = this.availabilitySession;
    if (!session || session.installing || !this.mounted) return;
    const observedEpoch = this.leaseEpoch;
    const available = session.host.availability!.get();
    if (this.availabilitySession !== session || observedEpoch !== this.leaseEpoch || !this.mounted)
      return;
    if (
      available.kind === 'available' &&
      this.currentBinding === available.binding &&
      (this.lease || this.attachingLease || this.acquiringEpoch === this.leaseEpoch)
    )
      return;
    const previous = this.lease;
    const epoch = this.revokeLease();
    this.retire([() => this.resetFacts(epoch, true), () => previous?.dispose()]);
    if (
      epoch !== this.leaseEpoch ||
      this.availabilitySession !== session ||
      !this.mounted ||
      available.kind !== 'available'
    )
      return;
    const binding = available.binding;
    if (!this.bindingIsCurrent(epoch, binding)) return;
    const projection = resolveScrollProjection(
      this.config,
      session.host.support,
      session.host.preference
    );
    if (!this.bindingIsCurrent(epoch, binding)) return;
    this.currentBinding = binding;
    this.acquiringEpoch = epoch;
    const attaching = { epoch, requests: [] as LeaseCommand[] };
    let initial: ScrollSurfaceSnapshot | undefined;
    let admitted = false;
    let returned: ScrollSurfaceHostLease | null = null;
    try {
      const attachment = this.createHostAttachment(epoch, projection, (snapshot) => {
        if (!this.bindingIsCurrent(epoch, binding)) return;
        if (!admitted) {
          initial = snapshot;
          return;
        }
        this.applySnapshot(snapshot);
      });
      if (!this.bindingIsCurrent(epoch, binding)) return;
      returned = session.host.attach(attachment, binding);
      if (!this.bindingIsCurrent(epoch, binding)) {
        const stale = returned;
        returned = null;
        this.retire([() => stale.dispose()]);
        return;
      }
      if (!initial)
        throw new Error(
          '[Scroll] missing-initial-snapshot: available host must synchronously report initial facts.'
        );
      this.resolvedProjection = projection;
      this.lease = returned;
      admitted = true;
      this.attachingLease = attaching;
      this.applySnapshot(initial);
      if (
        this.lease === returned &&
        this.bindingIsCurrent(epoch, binding) &&
        this.projectionOwned.get() === 'unresolved'
      ) {
        this.set(this.projectionOwned, initial.projection);
      }
      this.drainAttaching(attaching, returned, () => this.bindingIsCurrent(epoch, binding));
    } catch (error) {
      if (epoch === this.leaseEpoch) {
        const failedEpoch = this.revokeLease();
        const failedLease = returned;
        returned = null;
        try {
          this.retire([() => this.resetFacts(failedEpoch, true), () => failedLease?.dispose()]);
        } catch {
          /* Retain the first failure after attempting all cleanup. */
        }
      }
      if (!admitted && returned && epoch !== this.leaseEpoch) {
        try {
          const stale = returned;
          returned = null;
          this.retire([() => stale.dispose()]);
        } catch {
          /* Retain the acquisition failure. */
        }
      }
      throw error;
    } finally {
      if (this.attachingLease === attaching) this.attachingLease = null;
      if (this.acquiringEpoch === epoch) this.acquiringEpoch = null;
    }
  }

  private attachStatic(): void {
    const previous = this.lease;
    const epoch = this.revokeLease();
    const current = () => epoch === this.leaseEpoch && this.mounted;
    previous?.dispose();
    if (!current()) return;
    const host = this.getHost();
    if (!host) {
      this.set(this.projectionOwned, 'unresolved');
      if (!current()) return;
      this.set(this.endFollowStateOwned, 'off');
      if (!current()) return;
      this.set(this.endFollowRequestStatusOwned, 'idle');
      return;
    }
    const projection = resolveScrollProjection(this.config, host.support, host.preference);
    const attaching = { epoch, requests: [] as LeaseCommand[] };
    this.attachingLease = attaching;
    try {
      this.resolvedProjection = projection;
      this.set(this.projectionOwned, projection);
      if (!current()) return;
      const attachment = this.createHostAttachment(epoch);
      const lease = host.attach(attachment);
      if (!current()) {
        lease.dispose();
        return;
      }
      this.lease = lease;
      // Initial facts can synchronously change the requested axis before attach
      // returns its lease. Apply that latest configuration to the same session.
      if (attachment.config !== this.config) lease.update(this.createHostAttachment(epoch));
      // Keep the token while draining so reentrant requests join the tail,
      // rather than overtaking requests emitted by earlier fact watchers.
      this.drainAttaching(attaching, lease, () => epoch === this.leaseEpoch);
    } finally {
      if (!this.lease && epoch === this.leaseEpoch) this.resolvedProjection = null;
      if (this.attachingLease === attaching) this.attachingLease = null;
      if (this.acquiringEpoch === epoch) this.acquiringEpoch = null;
    }
  }

  private drainAttaching(
    attaching: { requests: LeaseCommand[] },
    lease: ScrollSurfaceHostLease,
    isCurrent: () => boolean
  ): void {
    for (const request of attaching.requests) {
      if (this.lease !== lease || !isCurrent()) break;
      if (request.kind === 'pause-following') lease.pauseFollowing?.();
      else lease.request(request);
    }
    const { waiting, waitingPause } = this;
    if (this.lease !== lease || !isCurrent()) return;
    this.waiting = null;
    this.waitingPause = false;
    if (waiting) lease.request({ kind: 'to', axis: this.config.axes as ScrollAxis, ...waiting });
    if (waitingPause && this.lease === lease && isCurrent()) lease.pauseFollowing?.();
  }

  private createHostAttachment(
    epoch = this.leaseEpoch,
    projection = this.resolvedProjection ??
      (this.projectionOwned.get() as Exclude<ScrollResolvedProjection, 'unresolved'>),
    onFacts?: (snapshot: ScrollSurfaceSnapshot) => void
  ): ScrollSurfaceHostAttachment {
    const composedChrome = this.resolveComposedChrome();
    const attachment: ScrollSurfaceHostAttachment = {
      config: this.config,
      projection,
      onFacts:
        onFacts ??
        ((snapshot) => {
          if (epoch !== this.leaseEpoch || !this.mounted) return;
          if (this.availabilitySession && !this.bindingIsCurrent(epoch, this.currentBinding))
            return;
          this.applySnapshot(snapshot);
        }),
      ...(composedChrome ? { composedChrome } : {}),
    };
    return Object.freeze(attachment);
  }

  private resolveComposedChrome(): ScrollComposedChromeHostBinding | null {
    const binding = this.composedChromeBinding;
    if (!binding) return null;
    const anatomyScope = this.anatomyPort.resolveDomainScope(binding.anatomy);
    if (anatomyScope === null) return null;
    const scope = this.contextPort.resolveScope(binding.scope, anatomyScope);
    if (scope === null || (scope !== anatomyScope && !Object.is(scope, anatomyScope))) return null;
    const scrollbars = this.anatomyPort.order.partsOf(binding.anatomy, binding.scrollbarRole, {
      missing: 'empty',
    });
    const controls = scrollbars.flatMap((scrollbar) => {
      const thumb = this.anatomyPort.descendantsOf(
        binding.anatomy,
        scrollbar,
        binding.thumbRole
      )[0];
      if (!thumb) return [];
      const trackTarget = this.anatomyPort.resolvePartTarget(scrollbar);
      const thumbTarget = this.anatomyPort.resolvePartTarget(thumb);
      if (!trackTarget || !thumbTarget) return [];
      return [
        Object.freeze({
          getAxis: () => this.readControlAxis(scrollbar, binding.orientationExpose),
          trackTarget,
          thumbTarget,
        }),
      ];
    });
    return Object.freeze({ scope, controls: Object.freeze(controls) });
  }

  private readControlAxis(part: AnatomyPartView, exposeKey: string): 'horizontal' | 'vertical' {
    const exposed = part.getExpose(exposeKey) as
      | { get?: () => unknown }
      | { kind: 'state'; state?: { get?: () => unknown } }
      | null;
    let state: { get?: () => unknown } | null | undefined = exposed as {
      get?: () => unknown;
    } | null;
    if (exposed && 'kind' in exposed && exposed.kind === 'state') state = exposed.state;
    return state?.get?.() === 'horizontal' ? 'horizontal' : 'vertical';
  }

  private writeStep<V>(handle: OwnedStateHandle<V>, value: V, epoch: number): boolean {
    this.set(handle, value);
    return epoch === this.snapshotEpoch;
  }

  private applySnapshot(snapshot: ScrollSurfaceSnapshot): void {
    const epoch = ++this.snapshotEpoch;
    if (
      this.writeStep(this.axesOwned, snapshot.axes, epoch) &&
      this.applyAxis(this.horizontalOwned, snapshot.horizontal, epoch) &&
      this.applyAxis(this.verticalOwned, snapshot.vertical, epoch) &&
      this.writeStep(this.scrollingOwned, snapshot.scrolling, epoch) &&
      this.writeStep(this.projectionOwned, snapshot.projection, epoch) &&
      this.writeStep(this.endFollowStateOwned, snapshot.endFollow.state, epoch)
    )
      this.writeStep(this.endFollowRequestStatusOwned, snapshot.endFollow.requestStatus, epoch);
  }

  private applyAxis(h: AxisOwnedHandles, snapshot: ScrollAxisSnapshot, epoch: number): boolean {
    const value = snapshot ?? EMPTY_AXIS;
    return (
      this.writeStep(h.position, clampRatio(value.position), epoch) &&
      this.writeStep(h.visibleRatio, clampRatio(value.visibleRatio), epoch) &&
      this.writeStep(h.canScrollBefore, value.canScrollBefore, epoch) &&
      this.writeStep(h.canScrollAfter, value.canScrollAfter, epoch) &&
      this.writeStep(h.atEnd, value.atEnd, epoch)
    );
  }

  private set<V>(handle: OwnedStateHandle<V>, value: V): void {
    if (Object.is(handle.get(), value)) return;
    this.statePort.set(handle, value, 'reason: scroll host fact');
  }

  private deferUntilRetired(): void {
    // Revoke old callbacks immediately; acquisition waits until every physical
    // disposer in the outer retirement has returned, including nested cleanup.
    this.leaseEpoch++;
    this.snapshotEpoch++;
    this.refreshAfterRetirement = true;
  }

  private retire(cleanups: readonly (() => void)[]): void {
    this.retirementDepth++;
    runAllSteps([
      ...cleanups,
      () => {
        this.retirementDepth--;
        if (!this.retirementDepth && this.refreshAfterRetirement) {
          this.refreshAfterRetirement = false;
          if (this.mounted) this.attach();
        }
      },
    ]);
  }

  private revokeLease(): number {
    const epoch = ++this.leaseEpoch;
    this.snapshotEpoch++;
    this.attachingLease = null;
    this.currentBinding = null;
    this.acquiringEpoch = null;
    this.lease = null;
    this.resolvedProjection = null;
    return epoch;
  }

  disconnect(terminal = false): void {
    const previous = this.lease;
    const epoch = this.revokeLease();
    const session = this.availabilitySession;
    this.availabilitySession = null;
    this.retire([
      ...(terminal ? [] : [() => this.resetFacts(epoch, !!session)]),
      () => previous?.dispose(),
      () => session?.off?.(),
    ]);
  }
}
