import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import type { FieldCheckboxExposes, FieldCheckboxProps } from '@proto.ui/prototypes-base/field';
import { asFieldCheckbox } from '@proto.ui/prototypes-base/field/checkbox/proto';
import { setupCheckboxRootVisual04 } from '../checkbox/root-visual04';
import type { ShadcnCheckboxRootExposes, ShadcnCheckboxRootProps } from '../checkbox/types';

export type ShadcnFieldCheckboxProps = FieldCheckboxProps & ShadcnCheckboxRootProps;
export type ShadcnFieldCheckboxExposes = FieldCheckboxExposes & ShadcnCheckboxRootExposes;
export default definePrototype({
  name: 'shadcn-field-checkbox',
  setup(def) {
    const state = asFieldCheckbox();
    setupCheckboxRootVisual04(def, state, { kind: 'some', value: state.invalid });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnFieldCheckboxProps, ShadcnFieldCheckboxExposes>;
