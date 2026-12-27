import { definePrototype } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
import { FORM_ACTION_VARIANTS, setupContentActionVisual04 } from '../content-action';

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
  name: 'liquid-glass-form-submit',
  setup(def) {
    const inherited = asFormSubmit();
    setupContentActionVisual04(def, inherited, FORM_ACTION_VARIANTS, 'prominent');
    return (r) => r.slot();
  },
});

export default formSubmit;
