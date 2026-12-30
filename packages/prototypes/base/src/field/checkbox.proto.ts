import { defineAsHook, type AsHook, type Prototype } from '@proto.ui/core/authoring';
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
  setup: (def) => setupCheckboxRoot(def, { fieldBinding: true }),
  projectHandle(captured, result: CheckboxHookResult | null = null) {
    return {
      stateHandles: captured.stateHandles,
      getState: captured.getState,
      getMethod: captured.getMethod,
      getAsHookHandle: captured.getAsHookHandle,
      render: (renderer: Parameters<CheckboxHookResult['render']>[0]) => {
        result?.__bindCheckedState?.(captured.stateHandles?.checked);
        return result ? result.render(renderer) : renderer.slot();
      },
    } as unknown as CheckboxHookResult;
  },
});

const fieldCheckbox = {
  name: 'base-field-checkbox',
  modules: (asFieldCheckbox as unknown as { modules?: readonly unknown[] }).modules,
  setup() {
    const result = asFieldCheckbox() as unknown as CheckboxHookResult;
    return result.render;
  },
} as unknown as Prototype<FieldCheckboxProps, FieldCheckboxExposes>;

export default fieldCheckbox;
