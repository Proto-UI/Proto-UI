import { definePrototype } from '@proto.ui/core';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import type { DuostrapSelectTriggerProps, DuostrapSelectTriggerExposes } from './types';
import { setupSelectTriggerVisual } from './trigger-visual';

export default definePrototype<DuostrapSelectTriggerProps, DuostrapSelectTriggerExposes>({
  name: 'duostrap-select-trigger',
  setup(def) {
    const state = asSelectTrigger().stateHandles;
    if (!state)
      throw new Error('[duostrap-select-trigger] Required Base state handles are missing.');
    return setupSelectTriggerVisual(def, state);
  },
});
