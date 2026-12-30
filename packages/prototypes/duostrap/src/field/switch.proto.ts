import { projectBase, useBaseVisual } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldSwitch,
  type FieldSwitchProps,
  type FieldSwitchExposes,
} from '@proto.ui/prototypes-base/field';
import { setupSwitchRootVisual } from '../switch/root-visual';

// Semantic Field composition: same Base switch owner and same family paint setup.
// The optional Field binding owns invalid/pending, disabled/readOnly policy and
// label pairing; this prototype adds no second activation or validation owner.
const prototype = definePrototype({
  name: 'duostrap-field-switch',
  setup() {
    const control = asFieldSwitch();
    const state = control.stateHandles;
    const binding = control.getAsHookHandle?.('as-optional-field-control');
    if (state === undefined || binding === undefined) {
      throw new Error('[duostrap-field-switch] Missing Base/Field facts.');
    }
    useBaseVisual((base) => setupSwitchRootVisual(base, state, binding.state.invalid));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<FieldSwitchProps, FieldSwitchExposes>(prototype, asFieldSwitch.modules);
