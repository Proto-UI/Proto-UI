import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import type { FieldRadioGroupExposes, FieldRadioGroupProps } from '@proto.ui/prototypes-base/field';
import { asFieldRadioGroup } from '@proto.ui/prototypes-base/field/radio-group/proto';
import { setupRadioGroupRootVisual } from '../radio-group/root-visual';
import type { ShadcnRadioGroupRootExposes, ShadcnRadioGroupRootProps } from '../radio-group/types';

export type ShadcnFieldRadioGroupProps = FieldRadioGroupProps & ShadcnRadioGroupRootProps;
export type ShadcnFieldRadioGroupExposes = FieldRadioGroupExposes & ShadcnRadioGroupRootExposes;
export default definePrototype({
  name: 'shadcn-field-radio-group',
  setup(def) {
    asFieldRadioGroup();
    setupRadioGroupRootVisual(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnFieldRadioGroupProps, ShadcnFieldRadioGroupExposes>;
