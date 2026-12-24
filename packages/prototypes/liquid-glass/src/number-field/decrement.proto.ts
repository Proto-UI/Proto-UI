import type {
  NumberFieldPartProps,
  NumberFieldStepExposes,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core';
import { asNumberFieldDecrement } from '@proto.ui/prototypes-base/number-field';
import { setupNumberFieldStepVisual } from './step-visual';

export default definePrototype<NumberFieldPartProps, NumberFieldStepExposes>({
  name: 'liquid-glass-number-field-decrement',
  modules: asNumberFieldDecrement.modules,
  setup(def) {
    const inherited = asNumberFieldDecrement();
    setupNumberFieldStepVisual(def, inherited.stateHandles!, 'start');
    return (r) => [
      r.slot(),
      r.el('span', { style: tw('pointer-events-none absolute end-0 top-1 h-6 w-px bg-stepper-divider') }),
    ];
  },
});
