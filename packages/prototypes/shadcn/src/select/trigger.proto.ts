import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes } from './types';
import { setupSelectTriggerVisual } from './trigger-visual';
export default definePrototype({
  name: 'shadcn-select-trigger',
  setup(def) {
    const state = asSelectTrigger().stateHandles;
    if (!state) throw new Error('[shadcn-select-trigger] Missing Base command facts');
    return setupSelectTriggerVisual(def, state);
  },
}) as Prototype<ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes>;
