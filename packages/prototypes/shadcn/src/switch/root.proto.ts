import { definePrototype } from '@proto.ui/core';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch';
import { setupSwitchRootVisual } from './root-visual';
import type { ShadcnSwitchRootExposes, ShadcnSwitchRootProps } from './types';
export default definePrototype<ShadcnSwitchRootProps, ShadcnSwitchRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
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
  name: 'shadcn-switch-root',
  modules: asSwitchRoot.modules,
  setup(def) {
    const inherited = asSwitchRoot();
    const state = inherited.stateHandles;
    if (!state) throw new Error('[shadcn-switch-root] Missing Base Switch facts');
    setupSwitchRootVisual(def, state);
    return inherited.render;
  },
});
