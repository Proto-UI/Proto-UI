import type { AsHookCaller, Prototype } from '@proto.ui/core';
import checkboxIndicatorProto, {
  asCheckboxIndicator as asCheckboxIndicatorProto,
  type CheckboxIndicatorHookResult,
} from './indicator.proto';
import type {
  CheckboxCheckedChangeDetail,
  CheckboxIndicatorAsHookContract,
  CheckboxIndicatorExposes,
  CheckboxIndicatorProps,
  CheckboxIndicatorStateHandles,
  CheckboxRootAsHookContract,
  CheckboxRootExposes,
  CheckboxRootProps,
  CheckboxRootStateHandles,
} from './types';

export { CHECKBOX_FAMILY, CHECKBOX_CONTEXT } from './shared';
export { asCheckboxRoot, default as checkboxRoot } from './root.proto';
export type {
  CheckboxCheckedChangeDetail,
  CheckboxRootProps,
  CheckboxRootExposes,
  CheckboxRootStateHandles,
  CheckboxRootAsHookContract,
  CheckboxIndicatorProps,
  CheckboxIndicatorExposes,
  CheckboxIndicatorStateHandles,
  CheckboxIndicatorAsHookContract,
  CheckboxIndicatorHookResult,
};

export const asCheckboxIndicator: AsHookCaller<
  CheckboxIndicatorProps,
  CheckboxIndicatorExposes,
  CheckboxIndicatorAsHookContract
> = asCheckboxIndicatorProto as unknown as AsHookCaller<
  CheckboxIndicatorProps,
  CheckboxIndicatorExposes,
  CheckboxIndicatorAsHookContract
>;

export const checkboxIndicator: Prototype<CheckboxIndicatorProps, CheckboxIndicatorExposes> =
  checkboxIndicatorProto as Prototype<CheckboxIndicatorProps, CheckboxIndicatorExposes>;
