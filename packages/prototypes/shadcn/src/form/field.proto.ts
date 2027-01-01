import type { FormFieldExposes } from '@proto.ui/prototypes-base/form';
import { definePrototype, tw } from '@proto.ui/core';
import { asFormField } from '@proto.ui/prototypes-base/form';
import type { ShadcnFormFieldProps } from './types';
import { setupFieldRootVisual } from '../field/visual';
export default definePrototype<ShadcnFormFieldProps, FormFieldExposes>({
  name: 'shadcn-form-field',
  modules: asFormField.modules,
  setup(def) {
    const inherited = asFormField();
    setupFieldRootVisual(def, inherited.stateHandles!.invalid);
    def.feedback.style.use(tw('flex-col'));
    return inherited.render;
  },
});
