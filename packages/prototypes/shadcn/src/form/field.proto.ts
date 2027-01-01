import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import type { FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { asFormField } from '@proto.ui/prototypes-base/form/field/proto';
import { setupFieldRootVisual } from '../field/visual';
import type { ShadcnFormFieldProps } from './types';

export default definePrototype({
  name: 'shadcn-form-field',
  setup(def) {
    const { invalid } = asFormField();
    setupFieldRootVisual(def, invalid);
    def.rule({ when: () => true, style: tw('flex-col') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnFormFieldProps, FormFieldExposes>;
