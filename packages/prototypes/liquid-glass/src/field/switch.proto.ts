import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldSwitch,
  type FieldSwitchExposes,
  type FieldSwitchProps,
} from '@proto.ui/prototypes-base/field';
import { setupLiquidSwitchRootVisual } from '../switch/root-visual';
import type { LiquidGlassSwitchRootProps } from '../switch/types';
import { projectBase, useBaseVisual } from './base-projection';

export type LiquidGlassFieldSwitchProps = FieldSwitchProps & LiquidGlassSwitchRootProps;
export type LiquidGlassFieldSwitchExposes = FieldSwitchExposes;

// Use the exact public semantic composition. An ordinary Switch substitution
// would lose the optional Field control lease, policies, reporting and label
// pairing; no second Switch or Field hook is installed for presentation.
const prototype = definePrototype({
  name: 'liquid-glass-field-switch',
  setup() {
    const inherited = asFieldSwitch();
    const state = inherited.stateHandles;
    const binding = inherited.getAsHookHandle!('as-optional-field-control');
    if (!state || !binding)
      throw new Error('[liquid-glass-field-switch] Base Switch and Field facts are required.');
    useBaseVisual((base) => setupLiquidSwitchRootVisual(base, state, binding.state.invalid));
    return (r) => r.slot();
  },
});

export default projectBase<LiquidGlassFieldSwitchProps, LiquidGlassFieldSwitchExposes>(
  prototype,
  asFieldSwitch.modules
);
