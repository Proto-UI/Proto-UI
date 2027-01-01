import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { setupSelectTriggerVisual } from './trigger-visual';
import type { ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes } from './types';

export default definePrototype({
  name: 'shadcn-select-trigger',
  setup(def) {
    const state = asSelectTrigger();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    return setupSelectTriggerVisual(def, state, state.focusVisible, style);
  },
}) as Prototype<ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes>;
