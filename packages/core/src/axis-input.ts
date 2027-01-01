import type { PropsBaseType } from '@proto.ui/types';
import type { AnatomyFamily } from './anatomy';
import type { RunHandle } from './handles';
import type { MoveGestureCancelReason } from './move';

/**
 * The contact itself, in the length unit of the host (CSS px on the Web). `mode`, `direction` and
 * `reverse` do not change these: x grows to the right and y downwards. A `cancel` repeats the last
 * sample, with its deltas at 0.
 */
export type AxisContactFacts = Readonly<{
  /** The place of the contact, from the top left corner of the region that is measured. */
  x: number;
  y: number;
  /** The way since the press. */
  distanceX: number;
  distanceY: number;
  pointerType: 'mouse' | 'touch' | 'pen' | 'unknown';
  /** 2 where the press is the second of a double press, as the platform counts them. */
  pressCount: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}>;

/** Experimental input seam. Domain values and keyboard intent stay in the consumer. */
export type AxisInputSample =
  | Readonly<{
      phase: 'start' | 'move' | 'end';
      /** Position clamped to the geometry interval. */
      position: number;
      /** Signed fractions of the start-time displacement basis (geometry span by default); intentionally not clamped. */
      delta: number;
      totalDelta: number;
      /** The vertical axis of a contact whose configured axis is `both`. */
      cross?: Readonly<{
        position: number;
        delta: number;
        totalDelta: number;
        velocity?: number;
      }>;
      /** What the ratios cannot say: the pointer, its way in the length unit of the host, the keys. */
      contact: AxisContactFacts;
      /**
       * Only at `end`: the speed of the last moments, in `totalDelta` per second. 0 after a rest.
       * Absent when the host has no clock for the contact.
       */
      velocity?: number;
      /** 仅接管布局过渡时在 start 提供当前显示比例。 */
      layoutProgress?: number;
      /** Opt-in start origin in the declared role's public order; null means input background. */
      originIndex?: number | null;
    }>
  | Readonly<{ phase: 'cancel'; reason: AxisInputCancelReason }>;

export type AxisInputCancelReason =
  | MoveGestureCancelReason
  | 'disabled'
  | 'configuration-changed'
  | 'invalid-geometry'
  | 'basis-changed';

export type AxisInputConfig = Readonly<{
  /** `both` follows a contact in two directions. It takes no travel and no recognition. */
  axis: 'horizontal' | 'vertical' | 'both';
  direction: 'ltr' | 'rtl';
  disabled: boolean;
  readOnly: boolean;
  /** Additional reversal, useful for a vertical value axis increasing upwards. */
  reverse: boolean;
  /** Draft opt-in recognition. Omitted initially means immediate; partial sync retains. */
  activation?: 'immediate' | 'directional';
  /** Omitted initial policy preserves start geometry; partial sync keeps the current policy. */
  contactBasis?: 'preserve-start' | 'cancel-on-extent-change';
}>;

export type AxisInputBinding = Readonly<{
  anatomy: AnatomyFamily;
  /** This hook's own claimed role, not an arbitrary family-wide input selector. */
  inputRole: string;
  /** The same part or its nearest same-family ancestor with this role. */
  geometryRole: string;
  /**
   * Optional same-domain presentation parts. The extent of one is excluded from travel. Several of
   * them are what the travel goes along, from the middle of the first to that of the last.
   */
  travelRole?: string;
  /** Sum of same-owner parts' extents for delta normalization; position is unchanged. */
  deltaBasisRole?: string;
  /** Same-owner role whose original input hit is observed without acquiring another contact. */
  originRole?: string;
}>;

export type AxisInputHandle<P extends PropsBaseType = PropsBaseType> = Readonly<{
  configure(binding: AxisInputBinding): void;
  on(callback: (run: RunHandle<P>, sample: AxisInputSample) => void): void;
  sync(config: Partial<AxisInputConfig>): void;
}>;

/** Privileged host attachment. Opaque targets are never exposed by AxisInputHandle. */
export type AxisInputHostBinding = Readonly<{
  inputTarget: unknown;
  geometryTarget: unknown;
  /** Host-private presentation geometry; never becomes an input or focus target. */
  travelTargets?: readonly unknown[];
  /** Host-private same-owner parts; zero-sized collapsed parts are allowed. */
  deltaBasisTargets?: readonly unknown[];
  /** Privileged ordered targets for originRole; never exposed to a prototype. */
  originTargets?: readonly unknown[];
  config: AxisInputConfig;
  onSample(sample: AxisInputSample): void;
}>;
export interface AxisInputHostLease {
  update(binding: AxisInputHostBinding): void;
  dispose(): void;
}
export interface AxisInputHost {
  attach(binding: AxisInputHostBinding): AxisInputHostLease;
}
