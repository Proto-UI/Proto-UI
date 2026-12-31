import { definePrototype, type AsHookCaller, type ExposeState } from '@proto.ui/core';
import { asBoundRadioGroup } from './radio-group-setup.proto';
import type {
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupRootAsHookContract,
} from '../radio-group/types';
import type { FieldControlBindingProps, FieldControlBindingHandles } from './types';
export type FieldRadioGroupProps = RadioGroupRootProps & FieldControlBindingProps;
export type FieldRadioGroupExposes = RadioGroupRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldRadioGroupAsHookContract = RadioGroupRootAsHookContract & {
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};
export const asFieldRadioGroup = asBoundRadioGroup as unknown as AsHookCaller<
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract
>;
export default definePrototype<FieldRadioGroupProps, FieldRadioGroupExposes>({
  name: 'base-field-radio-group',
  modules: asFieldRadioGroup.modules,
  setup: () => asFieldRadioGroup().render,
});
