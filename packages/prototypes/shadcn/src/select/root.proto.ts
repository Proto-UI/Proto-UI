import { setupSelectScope } from './style';
import { definePrototype } from '@proto.ui/core';
import { asSelectRoot } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectRootExposes, ShadcnSelectRootProps } from './types';

const selectRoot = definePrototype<ShadcnSelectRootProps, ShadcnSelectRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-select-root',
  setup(def) {
    setupSelectScope(def);
    // P-SHADCN-SELECT-BASE-INHERITANCE, P-SHADCN-SELECT-CURRENT-BASE-DEVIATIONS
    asSelectRoot();
  },
});

/** P-SHADCN-SELECT-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-COMPATIBILITY-SUBSET. */

export default selectRoot;
