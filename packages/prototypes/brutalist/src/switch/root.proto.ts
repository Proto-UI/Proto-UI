import { definePrototype } from '@proto.ui/core';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from './types';
import { setupSwitchRootVisual } from './root-visual';

export default definePrototype<BrutalistSwitchRootProps, BrutalistSwitchRootExposes>({
  rootSurface: {
    resolution: { kind: 'materialized' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-switch-root',
  modules: asSwitchRoot.modules,
  setup(def) {
    const control = asSwitchRoot();
    if (!control.stateHandles)
      throw new Error('[brutalist-switch-root] Missing Base Switch facts.');
    setupSwitchRootVisual(def, control.stateHandles);
    return control.render;
  },
});
