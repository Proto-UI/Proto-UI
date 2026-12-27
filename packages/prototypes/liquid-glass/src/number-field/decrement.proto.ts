import { definePrototype, tw } from '@proto.ui/core/authoring';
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
  name: 'liquid-glass-number-field-decrement',
  setup(def) {
    const inherited = asNumberFieldDecrement();
    setupNumberFieldStepVisual(def, inherited, 'start');
    return (r) => [
      r.slot(),
      r.el('span', {
        style: tw('pointer-events-none absolute end-0 top-1 h-6 w-px bg-stepper-divider'),
      }),
    ];
  },
});
export default numberFieldDecrement;
