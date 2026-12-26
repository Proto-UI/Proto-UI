import { definePrototype } from '@proto.ui/core/authoring';
import { asFormReset } from '@proto.ui/prototypes-base/form/reset/proto';
import { setupFormActionVisual04 } from './action-visual';

// Passive duostrap Button paint; Base Form remains the sole action owner.
const formReset = definePrototype({
  name: 'duostrap-form-reset',
  setup(def) {
    const inherited = asFormReset();
    setupFormActionVisual04(def, inherited, 'default');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default formReset;
