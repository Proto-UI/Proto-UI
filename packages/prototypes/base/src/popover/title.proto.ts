import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { POPOVER_FAMILY } from './authoring';

export const asPopoverTitle: AsHook<void> = defineAsHook({
  name: 'as-popover-title',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'title' });
    const accessible = asAccessible();
    accessible.part(POPOVER_FAMILY, { key: 'title' });
    accessible.nameFromContent();
  },
});

const popoverTitle = definePrototype({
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
  name: 'base-popover-title',
  setup() {
    asPopoverTitle();
    return (r) => r.slot();
  },
});

export default popoverTitle;
