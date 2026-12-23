import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { BrutalistCheckboxRootProps, BrutalistCheckboxRootExposes } from './types';

export const BrutalistCheckboxRoot: Prototype<
  BrutalistCheckboxRootProps,
  BrutalistCheckboxRootExposes
> = root as unknown as Prototype<BrutalistCheckboxRootProps, BrutalistCheckboxRootExposes>;
export const brutalistCheckboxRoot = BrutalistCheckboxRoot;
export {
  default as BrutalistCheckboxIndicator,
  default as brutalistCheckboxIndicator,
} from './indicator.proto';
export type * from './types';
