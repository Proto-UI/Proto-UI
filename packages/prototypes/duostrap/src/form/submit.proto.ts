import { definePrototype } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
import { setupFormActionVisual04 } from './action-visual';

// Passive duostrap Button paint; Base Form remains the sole action owner.
const formSubmit = definePrototype({
  name: 'duostrap-form-submit',
  setup(def) {
    const inherited = asFormSubmit();
    setupFormActionVisual04(def, inherited, 'primary');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default formSubmit;
