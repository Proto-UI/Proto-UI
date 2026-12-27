import { definePrototype } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
import { setupFormActionVisual04 } from './action-visual';

const formSubmit = definePrototype({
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
  name: 'shadcn-form-submit',
  setup(def) {
    const inherited = asFormSubmit();
    setupFormActionVisual04(def, inherited, 'submit');
    return (r) => r.slot();
  },
});

export default formSubmit;
