import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldIncrement } from '@proto.ui/prototypes-base/number-field/increment/proto';
import { setupNumberFieldStepVisual } from './step-visual';

const numberFieldIncrement = definePrototype({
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
  name: 'liquid-glass-number-field-increment',
  setup(def) {
    const inherited = asNumberFieldIncrement();
    setupNumberFieldStepVisual(def, inherited, 'end');
    return (r) => r.slot();
  },
});
export default numberFieldIncrement;
