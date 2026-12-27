import { definePrototype } from '@proto.ui/core/authoring';
import { asFormReset } from '@proto.ui/prototypes-base/form/reset/proto';
import { setupFormActionVisual04 } from './action-visual';

// Passive duostrap Button paint; Base Form remains the sole action owner.
const formReset = definePrototype({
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
  name: 'duostrap-form-reset',
  setup(def) {
    const inherited = asFormReset();
    setupFormActionVisual04(def, inherited, 'default');
    return (r) => r.slot();
  },
});

export default formReset;
