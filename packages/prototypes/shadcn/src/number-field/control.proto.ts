import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field/control/proto';
import { setupInputVisual04 } from '../input/visual04';
import { setupNumberInputVisual } from './input-visual';

export default definePrototype({
  name: 'shadcn-number-field-control',
  setup(def) {
    const state = asNumberFieldControl();
    setupInputVisual04(def, state, { kind: 'some', value: state.invalid }, true);
    setupNumberInputVisual(def, state);
    return (r) => r.nativeControl();
  },
});
