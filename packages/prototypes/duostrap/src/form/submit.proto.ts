import { definePrototype } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
import { setupFormActionVisual04 } from './action-visual';

// Passive duostrap Button paint; Base Form remains the sole action owner.
const formSubmit = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-form-submit',
  setup(def) {
    const inherited = asFormSubmit();
    setupFormActionVisual04(def, inherited, 'primary');
    return (r) => r.slot();
  },
});

export default formSubmit;
