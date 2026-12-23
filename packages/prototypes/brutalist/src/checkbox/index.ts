import type { Prototype } from '@proto.ui/core';
import indicator from './indicator.proto';
import root from './root.proto';
import type {
  BrutalistCheckboxIndicatorExposes,
  BrutalistCheckboxIndicatorProps,
  BrutalistCheckboxRootExposes,
  BrutalistCheckboxRootProps,
} from './types';

export const BrutalistCheckboxRoot: Prototype<
  BrutalistCheckboxRootProps,
  BrutalistCheckboxRootExposes
> = root as unknown as Prototype<BrutalistCheckboxRootProps, BrutalistCheckboxRootExposes>;
export const brutalistCheckboxRoot = BrutalistCheckboxRoot;
export const BrutalistCheckboxIndicator: Prototype<
  BrutalistCheckboxIndicatorProps,
  BrutalistCheckboxIndicatorExposes
> = indicator as unknown as Prototype<
  BrutalistCheckboxIndicatorProps,
  BrutalistCheckboxIndicatorExposes
>;
export const brutalistCheckboxIndicator = BrutalistCheckboxIndicator;
export type * from './types';
