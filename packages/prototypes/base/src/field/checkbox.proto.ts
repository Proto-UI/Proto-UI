import { defineAsHook, type AsHook } from '@proto.ui/core/authoring';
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

// 复位回调必须同步读到受控更新，卸载期间的嵌套复位也必须立即返回 false。
export default {
  name: 'base-field-checkbox',
  modules: asFieldCheckbox.modules,
  setup() {
    return asFieldCheckbox().render;
  },
};
