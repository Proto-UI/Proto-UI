import {
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import { setupModalMask, type ModalMask } from '../behaviors/modal-mask';
import type { OverlayTiming } from '../behaviors/overlay-presence';
import { ALERT_DIALOG_CONTEXT, ALERT_DIALOG_FAMILY } from './authoring';

export type AlertDialogMask = ModalMask;

/** What covers the page behind an alert dialog. A library that draws it differently gives its timing. */
export function setupAlertDialogMask(def: Definition, timing: OverlayTiming): AlertDialogMask {
  def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'mask' });
  const dialog = def.context.consumeOptional(ALERT_DIALOG_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(dialog);
    return facts.kind === 'some' && facts.value.open;
  });
  return setupModalMask(def, open, 'alert-dialog-mask', timing);
}

export const asAlertDialogMask: AsHook<AlertDialogMask> = defineAsHook<AlertDialogMask>({
  name: 'as-alert-dialog-mask',
  setup: (def) => setupAlertDialogMask(def, { enterDuration: 300, leaveDuration: 200 }),
});

const alertDialogMask = definePrototype({
  name: 'base-alert-dialog-mask',
  setup(def) {
    asAlertDialogMask();
    def.rule({ when: () => true, style: tw('fixed inset-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogMask;
