import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { POPOVER_FAMILY } from './authoring';

export const asPopoverDescription: AsHook<void> = defineAsHook({
  name: 'as-popover-description',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'description' });
    asAccessible().part(POPOVER_FAMILY, { key: 'description' });
  },
});

const popoverDescription = definePrototype({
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
  name: 'base-popover-description',
  setup() {
    asPopoverDescription();
    return (r) => r.slot();
  },
});

export default popoverDescription;
