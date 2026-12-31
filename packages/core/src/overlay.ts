import type { PropsBaseType } from '@proto.ui/types';
import type { AnatomyPartView } from './anatomy';
import type { ObservedStateHandle } from './state';
import type {
  AnchoredCollisionBoundary,
  AnchoredPositionSnapshot,
  AnchoredPositionStrategy,
} from './positioning';

export type OverlayPlacement = 'top' | 'right' | 'bottom' | 'left';
export type OverlayAlign = 'start' | 'center' | 'end';

export type OverlayFocusEntry = 'first' | 'selected' | 'content' | 'manual';
export type OverlayFocusRestore = 'trigger' | 'previous' | 'none';
export type OverlayLayerRole = 'overlay' | 'dialog-mask' | 'dialog-content' | (string & {});

export type OverlayReason =
  | 'trigger.press'
  | 'trigger.hover'
  | 'context.menu'
  | 'escape'
  | 'outside.press'
  | 'focus.outside'
  | 'item.commit'
  | 'controlled.sync'
  | 'programmatic'
  | (string & {});

export type OverlayDismissReason = 'escape' | 'outside.press' | 'focus.outside';

export type OverlayConfigPatch = Readonly<{
  defaultOpen?: boolean;
  closeOnEscape?: boolean;
  closeOnOutsidePress?: boolean;
  closeOnFocusOutside?: boolean;
  closeOnAnchorPress?: boolean;
  closeOnTriggerPress?: boolean;
  /** Participate in Boundary outside arbitration while logically open. Defaults to true. */
  boundaryStack?: boolean;
  placement?: OverlayPlacement;
  align?: OverlayAlign;
  sideOffset?: number;
  alignOffset?: number;
  anchored?: boolean;
  /** Project a host-root available region without choosing placement or visual gutters. */
  availableSpace?: boolean;
  availableLayout?: import('./positioning').AvailableLayoutBinding;
  strategy?: AnchoredPositionStrategy;
  avoidCollisions?: boolean;
  collisionBoundary?: AnchoredCollisionBoundary;
  collisionPadding?: number;
  excludeAnchorTranslation?: boolean;
  /** The box lies over the anchor instead of beside it. */
  overAnchor?: boolean;
  /** With `y`, a point of the viewport that takes the place of the anchor. */
  x?: number;
  y?: number;
  /** `false` leaves the point out, so the anchor part counts. */
  atPoint?: boolean;
  anchorWidth?: number;
  anchorHeight?: number;
  arrowWidth?: number;
  arrowHeight?: number;
  arrowRadius?: number;
  arrowPadding?: number;
  entry?: OverlayFocusEntry;
  restore?: OverlayFocusRestore;
  portal?: boolean;
  modal?: boolean;
  layerRole?: OverlayLayerRole;
  layerOffset?: number;
  meta?: Readonly<Record<string, unknown>>;
}>;

export type OverlayConfig = Readonly<{
  defaultOpen: boolean;
  closeOnEscape: boolean;
  closeOnOutsidePress: boolean;
  closeOnFocusOutside: boolean;
  closeOnAnchorPress: boolean;
  closeOnTriggerPress: boolean;
  boundaryStack: boolean;
  placement: OverlayPlacement;
  align: OverlayAlign;
  sideOffset: number;
  alignOffset: number;
  anchored: boolean;
  availableSpace?: boolean;
  availableLayout?: import('./positioning').AvailableLayoutBinding;
  strategy: AnchoredPositionStrategy;
  avoidCollisions: boolean;
  collisionBoundary: AnchoredCollisionBoundary;
  collisionPadding: number;
  excludeAnchorTranslation: boolean;
  overAnchor: boolean;
  x?: number;
  y?: number;
  /** `false` leaves the point out, so the anchor part counts. */
  atPoint?: boolean;
  anchorWidth?: number;
  anchorHeight?: number;
  arrowWidth?: number;
  arrowHeight?: number;
  arrowRadius?: number;
  arrowPadding?: number;
  entry: OverlayFocusEntry;
  restore: OverlayFocusRestore;
  portal: boolean;
  modal: boolean;
  layerRole: OverlayLayerRole;
  layerOffset: number;
  meta?: Readonly<Record<string, unknown>>;
}>;

export type OverlayPositionPatch = Readonly<
  Pick<
    OverlayConfigPatch,
    | 'placement'
    | 'align'
    | 'sideOffset'
    | 'alignOffset'
    | 'strategy'
    | 'avoidCollisions'
    | 'collisionBoundary'
    | 'collisionPadding'
    | 'excludeAnchorTranslation'
    | 'overAnchor'
    | 'x'
    | 'y'
    | 'atPoint'
    | 'anchorWidth'
    | 'anchorHeight'
    | 'arrowWidth'
    | 'arrowHeight'
    | 'arrowRadius'
    | 'arrowPadding'
  >
>;

export type OverlayRegistration = Readonly<{
  trigger: unknown | null;
  anchor: unknown | null;
  content: unknown | null;
}>;

/**
 * Supplies perceptual presence for an overlay. Only the active binding may
 * submit structural ViewIntent; binding a transition disables Overlay's
 * immediate presence driver.
 */
export type OverlayPresenceBinding<P extends PropsBaseType = PropsBaseType> = Readonly<{
  enter(): void;
  leave(): void;
  present: ObservedStateHandle<boolean, any>;
}>;

/** Runtime-only safe-part association; no host target reaches the author. */
export type OverlayTargetAlignmentBinding = Readonly<{
  family: import('./anatomy').AnatomyFamily;
  surface: AnatomyPartView;
  scrollport: AnatomyPartView;
  blockReference: AnatomyPartView;
  inlineReference: AnatomyPartView;
  blockTarget: AnatomyPartView;
  inlineTarget: AnatomyPartView;
  atStart: boolean;
  atEnd: boolean;
  constraints: import('./positioning').TargetAlignmentConstraints;
  /** Puts the start of `inlineTarget` on that of `inlineReference`. Ignored with `sizeMatch`. */
  inlineStart?: 'target';
  /** Safe parts only; physical size facts stay inside Positioning. */
  sizeMatch?: Readonly<{ reference: AnatomyPartView; targets: readonly AnatomyPartView[] }>;
  onAlignment(status: import('./positioning').TargetAlignmentStatus): void;
}>;

/** Independent safe-part edge sizing; no physical target or selection policy reaches the author. */
export type OverlaySizeMatchBinding = Readonly<{
  family: import('./anatomy').AnatomyFamily;
  surface: AnatomyPartView;
  reference: AnatomyPartView;
  targets: readonly AnatomyPartView[];
  onSizeMatch(status: import('./positioning').TargetAlignmentStatus): void;
}>;

export interface OverlayModuleHandle<P extends PropsBaseType = PropsBaseType> {
  open: ObservedStateHandle<boolean, P>;

  /** One current open-view resource pass; not renderer/native readiness. */
  afterViewReconciled(callback: () => void): () => void;

  isOpen(): boolean;
  openOverlay(reason?: OverlayReason): void;
  close(reason?: OverlayReason): void;
  toggle(reason?: OverlayReason): void;

  configure(patch: OverlayConfigPatch): void;
  /**
   * Setup-only. The enabled dismissals of `configure` ask `request` and no longer close the
   * layer. Its owner closes it, or refuses by leaving it open.
   */
  requestDismiss(request: (reason: OverlayDismissReason) => void): void;
  updatePosition(patch: OverlayPositionPatch): void;
  setPortal(portal: boolean): void;
  setAvailableLayout(layout: import('./positioning').AvailableLayoutFrame): void;

  registerTrigger(target: unknown): void;
  registerAnchor(target: unknown): void;
  /** Position only; existing anatomy still owns dismissal and focus restoration. */
  registerAnchorPart(part: AnatomyPartView): void;
  registerContent(target: unknown): void;
  registerTargetAlignment(binding: OverlayTargetAlignmentBinding | null): void;
  registerSizeMatch(binding: OverlaySizeMatchBinding | null): void;
  getPositionSnapshot(): AnchoredPositionSnapshot | null;
}

export interface OverlayHandle<
  P extends PropsBaseType = PropsBaseType,
> extends OverlayModuleHandle<P> {
  /** Keeps the host view mounted while logical open still gates Overlay resources. */
  keepMounted(): void;
  bindPresence(binding: OverlayPresenceBinding<P>): void;
}
