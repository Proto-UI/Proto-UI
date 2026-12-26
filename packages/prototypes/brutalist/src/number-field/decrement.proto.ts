import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldDecrement } from '@proto.ui/prototypes-base/number-field/decrement/proto';
import { setupNumberFieldStepVisual } from './step-visual';

const numberFieldDecrement = definePrototype({
  name: 'brutalist-number-field-decrement',
  setup(def) {
    const inherited = asNumberFieldDecrement();
    setupNumberFieldStepVisual(def, inherited);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default numberFieldDecrement;
