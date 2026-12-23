import type { Prototype } from '@proto.ui/core';
import indicator from './indicator.proto';
import root from './root.proto';
import type {
  CheckboxIndicatorExposes,
  CheckboxIndicatorProps,
  CheckboxRootExposes,
  CheckboxRootProps,
} from '@proto.ui/prototypes-base/checkbox';

export const checkboxRoot: Prototype<CheckboxRootProps, CheckboxRootExposes> =
  root as unknown as Prototype<CheckboxRootProps, CheckboxRootExposes>;
export const checkboxIndicator: Prototype<CheckboxIndicatorProps, CheckboxIndicatorExposes> =
  indicator as unknown as Prototype<CheckboxIndicatorProps, CheckboxIndicatorExposes>;
export type { CheckboxRootProps, CheckboxRootExposes } from '@proto.ui/prototypes-base/checkbox';
export type {
  CheckboxIndicatorProps,
  CheckboxIndicatorExposes,
} from '@proto.ui/prototypes-base/checkbox';
