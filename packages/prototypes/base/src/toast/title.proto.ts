import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { TOAST_FAMILY } from './authoring';

export const asToastTitle: AsHook<void> = defineAsHook({
  name: 'as-toast-title',
  setup(def) {
    def.anatomy.claim(TOAST_FAMILY, { role: 'title' });
    asAccessible().part(TOAST_FAMILY, { key: 'title' });
  },
});

const toastTitle = definePrototype({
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
  name: 'base-toast-title',
  setup() {
    asToastTitle();
    return (r) => r.slot();
  },
});

export default toastTitle;
