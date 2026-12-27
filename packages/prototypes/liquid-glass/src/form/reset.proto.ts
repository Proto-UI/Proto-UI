import { definePrototype } from '@proto.ui/core/authoring';
import { asFormReset } from '@proto.ui/prototypes-base/form/reset/proto';
import { FORM_ACTION_VARIANTS, setupContentActionVisual04 } from '../content-action';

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
  name: 'liquid-glass-form-reset',
  setup(def) {
    const inherited = asFormReset();
    setupContentActionVisual04(def, inherited, FORM_ACTION_VARIANTS, 'regular');
    return (r) => r.slot();
  },
});

export default formReset;
