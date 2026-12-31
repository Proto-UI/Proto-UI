import {
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import { setupModalMask, type ModalMask } from '../behaviors/modal-mask';
import type { OverlayTiming } from '../behaviors/overlay-presence';
import { DIALOG_CONTEXT, DIALOG_FAMILY } from './authoring';

export type DialogMask = ModalMask;

/** What covers the page behind a dialog. A library that draws it differently gives its timing. */
export function setupDialogMask(def: Definition, timing: OverlayTiming): DialogMask {
  // P-BASE-DIALOG-MASK-MODAL, P-BASE-DIALOG-MASK-NO-DISMISS, P-BASE-DIALOG-MASK-PASSTHROUGH,
  // P-BASE-DIALOG-MASK-PRESENCE
  def.anatomy.claim(DIALOG_FAMILY, { role: 'mask' });
  const dialog = def.context.consumeOptional(DIALOG_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.open;
  });
  return setupModalMask(def, open, 'dialog-mask', timing);
}

// P-BASE-DIALOG-MASK-AUTHORING-ENTRIES
export const asDialogMask: AsHook<DialogMask> = defineAsHook<DialogMask>({
  name: 'as-dialog-mask',
  setup: (def) => setupDialogMask(def, { enterDuration: 300, leaveDuration: 200 }),
});

const dialogMask = definePrototype({
  name: 'base-dialog-mask',
  setup(def) {
    asDialogMask();
    def.rule({ when: () => true, style: tw('fixed inset-0 z-40') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogMask;
