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
  name: 'base-toast-title',
  setup() {
    asToastTitle();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastTitle;
