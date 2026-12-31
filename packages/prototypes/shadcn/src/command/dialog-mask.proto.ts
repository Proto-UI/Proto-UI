import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDialogMask } from '@proto.ui/prototypes-base/dialog/overlay/proto';

/** Search composition's unpainted modal layer, not ordinary Dialog overlay.
 * MIT source: shadcn/ui3d98900e apps/v4/components/command-menu.tsx omits
 * DialogOverlay while Radix Dialog still supplies modality. Proto UI's modal
 * blocker belongs to Mask, so keep that semantic part without visible paint.
 * Explicit durations come from the same consumer profile as Content.
 */
const commandDialogMask = definePrototype({
  name: 'shadcn-command-dialog-mask',
  setup(def) {
    // P-SHADCN-COMMAND-DIALOG-MASK: no query/open owner or page-level backdrop.
    setupDialogMask(def, { enterDuration: 200, leaveDuration: 200 });
    def.rule({ when: () => true, style: tw('fixed inset-0 bg-transparent') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default commandDialogMask;
