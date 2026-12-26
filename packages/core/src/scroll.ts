import type { ContextKey, JsonObject, PropsBaseType } from '@proto.ui/types';
import type { AnatomyFamily, AnatomyPartView } from './anatomy';
import type { ObservedStateHandle } from './state';

export type ScrollAxis = 'horizontal' | 'vertical';
export type ScrollAxes = ScrollAxis | 'both';
export type ScrollProjectionPreference = 'auto' | 'system' | 'composed';
export type ScrollResolvedProjection = 'unresolved' | 'system' | 'composed';
export type ScrollEndFollowPolicy =
  | Readonly<{ mode: 'off' }>
  | Readonly<{ mode: 'while-at-end'; axis: ScrollAxis }>;
export type ScrollEndFollowState = 'off' | 'pending' | 'following' | 'paused';
export type ScrollEndFollowRequestStatus = 'idle' | 'pending' | 'applied' | 'rejected';
export type ScrollAnchorPolicy =
  | Readonly<{ mode: 'off' }>
  | Readonly<{ mode: 'preserve-visible'; axis: ScrollAxis }>;

export type ScrollEndFollowSnapshot = Readonly<{
  state: ScrollEndFollowState;
  requestStatus: ScrollEndFollowRequestStatus;
}>;

export type ScrollSurfaceConfigPatch = Readonly<{
  axes?: ScrollAxes;
  projection?: ScrollProjectionPreference;
  requireProjection?: Exclude<ScrollProjectionPreference, 'auto'>;
  endFollow?: ScrollEndFollowPolicy;
  anchor?: ScrollAnchorPolicy;
}>;

export type ScrollSurfaceConfig = Readonly<{
  axes: ScrollAxes;
  projection: ScrollProjectionPreference;
  requireProjection?: Exclude<ScrollProjectionPreference, 'auto'>;
  endFollow: ScrollEndFollowPolicy;
  anchor?: ScrollAnchorPolicy;
}>;

/**
 * Portable declaration for locating authored scrollbar chrome around one
 * logical surface. Concrete targets and geometry stay behind the host cap.
 */
export type ScrollComposedChromeBinding = Readonly<{
  scope: ContextKey<any>;
  anatomy: AnatomyFamily;
  scrollbarRole: string;
  thumbRole: string;
  orientationExpose: string;
}>;

export type ScrollAxisSnapshot = Readonly<{
  position: number;
  visibleRatio: number;
  canScrollBefore: boolean;
  canScrollAfter: boolean;
  atEnd: boolean;
}>;

export type ScrollSurfaceSnapshot = Readonly<{
  axes: ScrollAxes;
  horizontal: ScrollAxisSnapshot;
  vertical: ScrollAxisSnapshot;
  scrolling: boolean;
  projection: ScrollResolvedProjection;
  endFollow: ScrollEndFollowSnapshot;
}>;

export type ScrollSurfacePositionRequest =
  | Readonly<{ kind: 'by'; axis: ScrollAxis; delta: number }>
  | Readonly<{ kind: 'to'; axis: ScrollAxis; position: number; behavior?: 'smooth' | 'instant' }>
  | Readonly<{ kind: 'page'; axis: ScrollAxis; direction: 'before' | 'after' }>
  | Readonly<{ kind: 'control-drag'; axis: ScrollAxis; position: number; behavior?: 'instant' }>
  | Readonly<{ kind: 'to-end'; axis: ScrollAxis }>;

export type ScrollSurfaceRevealRequest = Readonly<{
  kind: 'reveal';
  axis: 'vertical';
  family: AnatomyFamily;
  part: AnatomyPartView;
}>;

export type ScrollSurfaceRequest = ScrollSurfacePositionRequest | ScrollSurfaceRevealRequest;

export type ScrollSurfaceRequestOutcome =
  | Readonly<{ kind: 'dispatched' }>
  | Readonly<{ kind: 'queued' }>
  | Readonly<{ kind: 'rejected'; reason: 'not-mounted' | 'not-declared' | 'unavailable' }>;

export type ScrollAxisFactsHandle<P extends PropsBaseType = PropsBaseType> = Readonly<{
  position: ObservedStateHandle<number, P>;
  visibleRatio: ObservedStateHandle<number, P>;
  canScrollBefore: ObservedStateHandle<boolean, P>;
  canScrollAfter: ObservedStateHandle<boolean, P>;
  atEnd: ObservedStateHandle<boolean, P>;
}>;

export type ScrollEndFollowFactsHandle<P extends PropsBaseType = PropsBaseType> = Readonly<{
  state: ObservedStateHandle<ScrollEndFollowState, P>;
  requestStatus: ObservedStateHandle<ScrollEndFollowRequestStatus, P>;
}>;

export interface ScrollSurfaceHandle<P extends PropsBaseType = PropsBaseType> {
  axes: ObservedStateHandle<ScrollAxes, P>;
  horizontal: ScrollAxisFactsHandle<P>;
  vertical: ScrollAxisFactsHandle<P>;
  scrolling: ObservedStateHandle<boolean, P>;
  projection: ObservedStateHandle<ScrollResolvedProjection, P>;
  endFollow: ScrollEndFollowFactsHandle<P>;

  configure(patch: ScrollSurfaceConfigPatch): void;
  /** Callback-only active-axis update; projection and end-follow remain setup-owned. */
  sync(patch: Readonly<{ axes?: ScrollAxes }>): void;
  bindComposedChrome(binding: ScrollComposedChromeBinding): void;
  request(request: ScrollSurfaceRequest): ScrollSurfaceRequestOutcome;
  /**
   * Pause the current end-follow lease without moving the reading position or
   * focus. Cancels a pending end request; resume uses `to-end` or reader arrival.
   * Unsupported, disabled, detached, or retired leases reject the command.
   */
  pauseFollowing(): ScrollSurfaceRequestOutcome;
  getSnapshot(): ScrollSurfaceSnapshot;
}

export type ScrollSurfaceHostSupport = Readonly<{
  system: boolean;
  composed: boolean;
}>;

export type ScrollSurfaceHostConnection = Readonly<{
  config: ScrollSurfaceConfig;
  projection: Exclude<ScrollResolvedProjection, 'unresolved'>;
  onFacts(snapshot: ScrollSurfaceSnapshot): void;
}>;
