import type { Prototype } from '@proto.ui/core';
import checkboxIndicatorProto from './indicator.proto';
import checkboxRootProto from './root.proto';
import type {
  ShadcnCheckboxIndicatorExposes,
  ShadcnCheckboxIndicatorProps,
  ShadcnCheckboxRootExposes,
  ShadcnCheckboxRootProps,
} from './types';

export const checkboxRoot: Prototype<ShadcnCheckboxRootProps, ShadcnCheckboxRootExposes> =
  checkboxRootProto as unknown as Prototype<ShadcnCheckboxRootProps, ShadcnCheckboxRootExposes>;
export const checkboxIndicator: Prototype<
  ShadcnCheckboxIndicatorProps,
  ShadcnCheckboxIndicatorExposes
> = checkboxIndicatorProto as unknown as Prototype<
  ShadcnCheckboxIndicatorProps,
  ShadcnCheckboxIndicatorExposes
>;
export { checkboxRoot as shadcnCheckboxRoot, checkboxIndicator as shadcnCheckboxIndicator };
export type * from './types';
export { default as componentPreset, shadcnCheckboxComponentPreset } from './preset';
export {
  shadcnCheckboxLabelComposition,
  createShadcnCheckboxLabelComposition,
} from './composition';
export type { ShadcnCheckboxLabelCompositionInstance } from './composition';
