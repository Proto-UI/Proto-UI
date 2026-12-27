import { definePrototype } from '@proto.ui/core/authoring';
import { asFormReset } from '@proto.ui/prototypes-base/form/reset/proto';
import { setupFormActionVisual04 } from './action-visual';

const formReset = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-form-reset',
  setup(def) {
    const inherited = asFormReset();
    setupFormActionVisual04(def, inherited, 'reset');
    return (r) => r.slot();
  },
});

export default formReset;
