import { definePrototype } from '@proto.ui/core';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes } from './types';
import { setupSelectTriggerVisual } from './trigger-visual';
export default definePrototype<ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-select-trigger',
  setup(def) {
    const state = asSelectTrigger().stateHandles;
    if (!state) throw new Error('[shadcn-select-trigger] Missing Base command facts');
    return setupSelectTriggerVisual(def, state);
  },
});
