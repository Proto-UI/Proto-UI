import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldDecrement } from '@proto.ui/prototypes-base/number-field/decrement/proto';
import { setupNumberFieldStepVisual } from './step-visual';

const numberFieldDecrement = definePrototype({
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
  name: 'brutalist-number-field-decrement',
  setup(def) {
    const inherited = asNumberFieldDecrement();
    setupNumberFieldStepVisual(def, inherited);
    return (r) => r.slot();
  },
});
export default numberFieldDecrement;
