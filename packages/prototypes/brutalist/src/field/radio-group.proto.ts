import type { Prototype } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldRadioGroup,
  type FieldRadioGroupProps,
  type FieldRadioGroupExposes,
} from '@proto.ui/prototypes-base/field';
import type {
  BrutalistRadioGroupRootProps,
  BrutalistRadioGroupRootExposes,
} from '../radio-group/types';
import { setupRadioGroupRootVisual } from '../radio-group/root-visual';
export type BrutalistFieldRadioGroupProps = FieldRadioGroupProps & BrutalistRadioGroupRootProps;
export type BrutalistFieldRadioGroupExposes = FieldRadioGroupExposes &
  BrutalistRadioGroupRootExposes;
const prototype = definePrototype({
  name: 'brutalist-field-radio-group',
  setup(def) {
    asFieldRadioGroup();
    setupRadioGroupRootVisual(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<
  BrutalistFieldRadioGroupProps,
  BrutalistFieldRadioGroupExposes
>;
