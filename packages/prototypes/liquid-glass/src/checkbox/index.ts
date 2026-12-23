import type { Prototype } from '@proto.ui/core';
import indicator from './indicator.proto';
import root from './root.proto';
import type {
  LiquidGlassCheckboxIndicatorExposes,
  LiquidGlassCheckboxIndicatorProps,
  LiquidGlassCheckboxRootExposes,
  LiquidGlassCheckboxRootProps,
} from './types';

export const checkboxRoot: Prototype<LiquidGlassCheckboxRootProps, LiquidGlassCheckboxRootExposes> =
  root as unknown as Prototype<LiquidGlassCheckboxRootProps, LiquidGlassCheckboxRootExposes>;
export const liquidGlassCheckboxRoot = checkboxRoot;
export const checkboxIndicator: Prototype<
  LiquidGlassCheckboxIndicatorProps,
  LiquidGlassCheckboxIndicatorExposes
> = indicator as unknown as Prototype<
  LiquidGlassCheckboxIndicatorProps,
  LiquidGlassCheckboxIndicatorExposes
>;
export const liquidGlassCheckboxIndicator = checkboxIndicator;
export type * from './types';
