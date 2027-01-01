import { definePrototype } from '@proto.ui/core/authoring';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field/input/proto';
import { setupInputVisual04 } from '../input/visual04';
import { setupNumberInputVisual } from './input-visual';

/** Proto numeric draft editor borrowing pinned Input paint, not an upstream NumberField API. */
export default definePrototype({
  name: 'shadcn-number-field-input',
  setup(def) {
    const state = asNumberFieldInput();
    setupInputVisual04(def, state);
    setupNumberInputVisual(def, state);
    return (r) => r.nativeControl();
  },
});
