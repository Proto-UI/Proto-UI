import type { Prototype } from '@proto.ui/core';
import checkboxIndicator from './indicator.proto';
import checkboxRootProto from './root.proto';
import type { ShadcnCheckboxRootProps, ShadcnCheckboxRootExposes } from './types';

export const checkboxRoot: Prototype<ShadcnCheckboxRootProps, ShadcnCheckboxRootExposes> =
  checkboxRootProto as unknown as Prototype<ShadcnCheckboxRootProps, ShadcnCheckboxRootExposes>;
export { checkboxIndicator };
export { checkboxRoot as shadcnCheckboxRoot, checkboxIndicator as shadcnCheckboxIndicator };
export type * from './types';
export { default as componentPreset, shadcnCheckboxComponentPreset } from './preset';
export {
  shadcnCheckboxLabelComposition,
  createShadcnCheckboxLabelComposition,
} from './composition';
export type { ShadcnCheckboxLabelCompositionInstance } from './composition';
