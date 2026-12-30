import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectRadioGroupRoot,
  setupRadioGroupRoot,
  type RadioGroupRootHookResult,
} from '../radio-group/root.proto';
import type {
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupRootAsHookContract,
} from '../radio-group/types';
import type { FieldControlBindingProps, FieldControlBindingHandles } from './types';
export type FieldRadioGroupProps = RadioGroupRootProps & FieldControlBindingProps;
export type FieldRadioGroupExposes = RadioGroupRootExposes & {
  invalid: import('@proto.ui/core').ExposeState<boolean>;
  pending: import('@proto.ui/core').ExposeState<boolean>;
};
export type FieldRadioGroupAsHookContract = RadioGroupRootAsHookContract & {
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};
export const asFieldRadioGroup: AsHook<RadioGroupRootHookResult> = defineAsHook<
  RadioGroupRootHookResult
>({
  name: 'as-field-radio-group',
  setup: (def) => setupRadioGroupRoot(def, true),
  projectHandle: projectRadioGroupRoot,
});
export default definePrototype({
  name: 'base-field-radio-group',
  setup(def) {
    const result = setupRadioGroupRoot(def, true);
    return result.render;
  },
});
