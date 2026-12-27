import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY } from './authoring';

export const asSelectSeparator: AsHook<void> = defineAsHook({
  name: 'as-select-separator',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'separator' });
    asAccessible().tree({ hidden: true });
  },
  projectHandle() {
    return { render: () => null } as unknown as void;
  },
});

const selectSeparator = definePrototype({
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
  name: 'base-select-separator',
  setup() {
    asSelectSeparator();
    return () => null;
  },
});

export default selectSeparator;
