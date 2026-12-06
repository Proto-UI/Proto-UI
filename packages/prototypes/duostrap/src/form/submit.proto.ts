import { definePrototype } from '@proto.ui/core';
import { asFormSubmit, type FormActionExposes } from '@proto.ui/prototypes-base/form';
import { setupFormActionVisual, type DuostrapFormActionProps } from './action-visual';

// Passive duostrap Button paint; Base Form remains the sole action owner.
export default definePrototype<DuostrapFormActionProps, FormActionExposes>({
  name: 'duostrap-form-submit',
  modules: asFormSubmit.modules,
  setup(def) {
    const inherited = asFormSubmit();
    setupFormActionVisual(def, inherited.stateHandles!, 'primary');
    return inherited.render;
  },
});
