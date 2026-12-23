import type { AsHookCaller, Prototype } from '@proto.ui/core';
import checkboxRootProto, {
  asCheckboxRoot as asCheckboxRootProto,
  type CheckboxRootHookResult,
} from './root.proto';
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
  CheckboxRootHookResult,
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

export const asCheckboxRoot: AsHookCaller<
  CheckboxRootProps,
  CheckboxRootExposes,
  CheckboxRootAsHookContract
> = asCheckboxRootProto as unknown as AsHookCaller<
  CheckboxRootProps,
  CheckboxRootExposes,
  CheckboxRootAsHookContract
>;

export const checkboxRoot: Prototype<CheckboxRootProps, CheckboxRootExposes> =
  checkboxRootProto as Prototype<CheckboxRootProps, CheckboxRootExposes>;
