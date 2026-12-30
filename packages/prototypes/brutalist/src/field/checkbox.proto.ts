import { type Prototype, useBaseVisual } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldCheckbox,
  type FieldCheckboxProps,
  type FieldCheckboxExposes,
} from '@proto.ui/prototypes-base/field';
import type { BrutalistCheckboxRootProps, BrutalistCheckboxRootExposes } from '../checkbox/types';
import { setupCheckboxRootVisual } from '../checkbox/root-visual';

export type BrutalistFieldCheckboxProps = FieldCheckboxProps & BrutalistCheckboxRootProps;
export type BrutalistFieldCheckboxExposes = FieldCheckboxExposes & BrutalistCheckboxRootExposes;
const prototype = definePrototype({
  name: 'brutalist-field-checkbox',
  setup() {
    const control = asFieldCheckbox();
    const binding = control.getAsHookHandle!('as-optional-field-control');
    const state = control.stateHandles;
    if (typeof state === 'undefined' || typeof binding === 'undefined')
      throw new Error('[brutalist-field-checkbox] Missing Base/Field facts.');
    useBaseVisual((base) => setupCheckboxRootVisual(base, state, binding.state.invalid));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<BrutalistFieldCheckboxProps, BrutalistFieldCheckboxExposes>;
