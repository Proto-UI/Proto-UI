import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { LiquidGlassCheckboxRootProps, LiquidGlassCheckboxRootExposes } from './types';

export const checkboxRoot: Prototype<LiquidGlassCheckboxRootProps, LiquidGlassCheckboxRootExposes> =
  root as unknown as Prototype<LiquidGlassCheckboxRootProps, LiquidGlassCheckboxRootExposes>;
export const liquidGlassCheckboxRoot = checkboxRoot;
export {
  default as checkboxIndicator,
  default as liquidGlassCheckboxIndicator,
} from './indicator.proto';
export type * from './types';
