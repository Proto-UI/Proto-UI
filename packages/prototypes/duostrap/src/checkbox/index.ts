import type { Prototype } from '@proto.ui/core';
import root from './root.proto';
import type { CheckboxRootProps, CheckboxRootExposes } from '@proto.ui/prototypes-base/checkbox';

export const checkboxRoot: Prototype<CheckboxRootProps, CheckboxRootExposes> =
  root as unknown as Prototype<CheckboxRootProps, CheckboxRootExposes>;
export { default as checkboxIndicator } from './indicator.proto';
export type { CheckboxRootProps, CheckboxRootExposes } from '@proto.ui/prototypes-base/checkbox';
export type {
  CheckboxIndicatorProps,
  CheckboxIndicatorExposes,
} from '@proto.ui/prototypes-base/checkbox';
