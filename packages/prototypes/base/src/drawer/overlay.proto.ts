import { defineAsHook, definePrototype, tw, type AsHook } from '@proto.ui/core/authoring';
import { setupMask, type MaskBehavior } from '../dialog/mask';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';

export const asDrawerMask: AsHook<MaskBehavior> = defineAsHook<MaskBehavior>({
  name: 'as-drawer-mask',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'mask' });
    return setupMask(
      def,
      'drawer-mask',
      DRAWER_CONTEXT,
      (owner) => owner.open && owner.contentAdmitted
    );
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
