import { definePrototype, tw } from '@proto.ui/core';
import { asComboboxRoot } from '@proto.ui/prototypes-base/combobox';
import type { ComboboxRootProps, ComboboxRootExposes } from './types';
import { setupShadcnStyleScope } from '../style-scope';
export default definePrototype<ComboboxRootProps, ComboboxRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-combobox-root',
  modules: asComboboxRoot.modules,
  setup(def) {
    const behavior = asComboboxRoot();
    setupShadcnStyleScope(def);
    def.feedback.style.use(tw('relative flex min-w-0 w-full max-w-md items-center gap-1.5'));
    return behavior.render;
  },
});
