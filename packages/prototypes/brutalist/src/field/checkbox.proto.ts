import { projectBase, defineBaseVisual } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldCheckbox,
  type FieldCheckboxProps,
  type FieldCheckboxExposes,
} from '@proto.ui/prototypes-base/field';
import type { BrutalistCheckboxRootProps, BrutalistCheckboxRootExposes } from '../checkbox/types';
import { setupCheckboxRootVisual } from '../checkbox/root-visual';

const useCheckboxRootVisual = defineBaseVisual('brutalist-field-checkbox-visual', setupCheckboxRootVisual);
export type BrutalistFieldCheckboxProps = FieldCheckboxProps & BrutalistCheckboxRootProps;
export type BrutalistFieldCheckboxExposes = FieldCheckboxExposes & BrutalistCheckboxRootExposes;
const prototype = definePrototype({
  name: 'brutalist-field-checkbox',
  setup() {
    const control = asFieldCheckbox();
    const binding = control.getAsHookHandle!('as-optional-field-control');
    if (!control.stateHandles || !binding)
      throw new Error('[brutalist-field-checkbox] Missing Base/Field facts.');
    useCheckboxRootVisual(control.stateHandles, binding.state.invalid);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<BrutalistFieldCheckboxProps, BrutalistFieldCheckboxExposes>(prototype);
