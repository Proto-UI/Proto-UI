import type {
  PopoverContentProps as BasePopoverContentProps,
  PopoverTriggerProps as BasePopoverTriggerProps,
  PopoverCloseProps as BasePopoverCloseProps,
} from '@proto.ui/prototypes-base/popover';

export type LiquidGlassMaterialMode = 'auto' | 'opaque';
export type LiquidGlassProminence = 'regular' | 'prominent';

/** The panel moves on a spring, so it has no durations. */
export type PopoverContentProps = Omit<
  BasePopoverContentProps,
  'enterDuration' | 'leaveDuration'
> & {
  material?: LiquidGlassMaterialMode;
  prominence?: LiquidGlassProminence;
  /** Points at the trigger, as in iOS and macOS. Without it, `sideOffset` 4 is enough. */
  arrow?: boolean;
};

export type PopoverTriggerProps = BasePopoverTriggerProps & {
  material?: LiquidGlassMaterialMode;
  prominence?: LiquidGlassProminence;
};

export type PopoverCloseProps = BasePopoverCloseProps & {
  prominence?: LiquidGlassProminence;
};
