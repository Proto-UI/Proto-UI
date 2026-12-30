import { defineAsHook, definePrototype, tw, type AsHook } from '@proto.ui/core/authoring';
import { DIALOG_CONTEXT, DIALOG_FAMILY } from './command';
import { setupMask, type MaskBehavior } from './mask';

// P-BASE-DIALOG-MASK-AUTHORING-ENTRIES
export const asDialogMask: AsHook<MaskBehavior> = defineAsHook<MaskBehavior>({
  name: 'as-dialog-mask',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'mask' });
    return setupMask(def, 'dialog-mask', DIALOG_CONTEXT, (owner) => owner.open);
  },
});

export default definePrototype({
  name: 'base-dialog-mask',
  setup(def) {
    asDialogMask();
    def.rule({ when: () => true, style: tw('fixed inset-0 z-40') });
    return (r) => r.slot();
  },
});
