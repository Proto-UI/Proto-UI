import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldIncrement } from '@proto.ui/prototypes-base/number-field/increment/proto';
import { setupNumberFieldStepVisual } from './step-visual';

const numberFieldIncrement = definePrototype({
  name: 'brutalist-number-field-increment',
  setup(def) {
    const inherited = asNumberFieldIncrement();
    setupNumberFieldStepVisual(def, inherited);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default numberFieldIncrement;
