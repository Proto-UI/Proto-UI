import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { TOAST_FAMILY } from './authoring';

export const asToastDescription: AsHook<void> = defineAsHook({
  name: 'as-toast-description',
  setup(def) {
    def.anatomy.claim(TOAST_FAMILY, { role: 'description' });
    asAccessible().part(TOAST_FAMILY, { key: 'description' });
  },
});

const toastDescription = definePrototype({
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
  name: 'base-toast-description',
  setup() {
    asToastDescription();
    return (r) => r.slot();
  },
});

export default toastDescription;
