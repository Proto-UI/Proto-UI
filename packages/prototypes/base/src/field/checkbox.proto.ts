import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import type { ExposeState } from '@proto.ui/core';
import { setupCheckboxRoot, type CheckboxHookResult } from './checkbox-legacy';
import type {
  CheckboxRootProps,
  CheckboxRootExposes,
  CheckboxRootAsHookContract,
} from '../checkbox/types';
import type { FieldControlBindingProps, FieldControlBindingHandles } from './types';

export type FieldCheckboxProps = CheckboxRootProps & FieldControlBindingProps;
export type FieldCheckboxExposes = CheckboxRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldCheckboxAsHookContract = CheckboxRootAsHookContract & {
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};

export const asFieldCheckbox: AsHook<CheckboxHookResult> = defineAsHook<CheckboxHookResult>({
  name: 'as-field-checkbox',
  setup: setupCheckboxRoot,
  projectHandle(captured) {
    return captured as unknown as CheckboxHookResult;
  },
});

export default definePrototype({
  name: 'base-field-checkbox',
  setup(def) {
    return setupCheckboxRoot(def).render;
  },
});
