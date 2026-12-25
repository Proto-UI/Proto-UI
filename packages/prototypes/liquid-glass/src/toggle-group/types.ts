import type {
  ToggleGroupRootProps,
  ToggleGroupRootExposes,
  ToggleGroupItemProps,
  ToggleGroupItemExposes,
  ToggleGroupIndicatorProps,
  ToggleGroupIndicatorExposes,
} from '@proto.ui/prototypes-base/toggle-group';

export type LiquidGlassToggleGroupVariant = 'regular' | 'prominent';
export type LiquidGlassToggleGroupSize = 'default' | 'sm' | 'lg';
export type LiquidGlassToggleGroupMaterial = 'auto' | 'opaque';

export interface LiquidGlassToggleGroupRootProps extends ToggleGroupRootProps {
  /** `prominent` marks the selected item with the accent colour. */
  variant?: LiquidGlassToggleGroupVariant;
  size?: LiquidGlassToggleGroupSize;
  /** `opaque` keeps the mark of the selected item filled while it moves. */
  material?: LiquidGlassToggleGroupMaterial;
}

export type LiquidGlassToggleGroupRootExposes = ToggleGroupRootExposes;

export interface LiquidGlassToggleGroupItemProps extends ToggleGroupItemProps {
  variant?: LiquidGlassToggleGroupVariant;
  size?: LiquidGlassToggleGroupSize;
}

export type LiquidGlassToggleGroupItemExposes = ToggleGroupItemExposes;

export type LiquidGlassToggleGroupIndicatorProps = ToggleGroupIndicatorProps;
export type LiquidGlassToggleGroupIndicatorExposes = ToggleGroupIndicatorExposes;
