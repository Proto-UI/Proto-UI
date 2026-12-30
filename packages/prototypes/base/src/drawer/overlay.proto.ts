import { defineAsHook, definePrototype, tw, type AsHook } from '@proto.ui/core/authoring';
import { setupMask, type MaskBehavior } from '../dialog/mask';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';

export const asDrawerMask: AsHook<MaskBehavior> = defineAsHook<MaskBehavior>({
  name: 'as-drawer-mask',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'mask' });
    const context = def.context.consumeOptional(DRAWER_CONTEXT);
    const target = def.derive<boolean>('maskTarget', (read) => {
      const owner = read.get(context);
      return owner.kind === 'some' && owner.value.open && owner.value.contentAdmitted;
    });
    return setupMask(def, 'drawer-mask', target);
  },
});

export default definePrototype({
  name: 'base-drawer-mask',
  setup(def) {
    asDrawerMask();
    def.rule({ when: () => true, style: tw('fixed inset-0') });
    return (r) => r.slot();
  },
});
