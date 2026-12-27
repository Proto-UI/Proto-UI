import { definePrototype, tw } from '@proto.ui/core';
import {
  asDropdownRoot,
  type DropdownRootProps,
  type DropdownRootExposes,
} from '@proto.ui/prototypes-base/dropdown';
export default definePrototype<DropdownRootProps, DropdownRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-dropdown-root',
  modules: asDropdownRoot.modules,
  setup(def) {
    const behavior = asDropdownRoot();
    def.feedback.style.use(tw('relative inline-block'));
    return behavior.render;
  },
});
