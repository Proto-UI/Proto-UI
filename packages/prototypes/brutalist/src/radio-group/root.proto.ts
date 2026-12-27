import { definePrototype } from '@proto.ui/core';
import { asRadioGroupRoot } from '@proto.ui/prototypes-base/radio-group';
import type { BrutalistRadioGroupRootProps, BrutalistRadioGroupRootExposes } from './types';
import { setupRadioGroupRootVisual } from './root-visual';
export default definePrototype<BrutalistRadioGroupRootProps, BrutalistRadioGroupRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-radio-group-root',
  setup(def) {
    const group = asRadioGroupRoot();
    setupRadioGroupRootVisual(def);
    return group.render;
  },
});
