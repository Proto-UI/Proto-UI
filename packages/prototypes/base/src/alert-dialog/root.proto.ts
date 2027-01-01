import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupOverlayRoot } from '../behaviors/overlay-root';
import { ALERT_DIALOG_CONTEXT, ALERT_DIALOG_FAMILY } from './authoring';

export type AlertDialogRoot = { open: StateHandle<boolean> };

export const asAlertDialogRoot: AsHook<AlertDialogRoot> = defineAsHook<AlertDialogRoot>({
  name: 'as-alert-dialog-root',
  setup(def) {
    def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'root' });
    // P-BASE-ALERT-DIALOG-OWNER
    const root = setupOverlayRoot(def);
    def.expose.method('openAlertDialog', root.openByMethod);
    def.context.provide(ALERT_DIALOG_CONTEXT, (read) => ({
      open: read.get(root.open),
      disabled: read.get(root.disabled),
      a11yLabel: read.get(root.a11yLabel),
      focusReason: read.get(root.focusReason),
    }));
    return { open: root.open };
  },
});

const alertDialogRoot = definePrototype({
  name: 'base-alert-dialog-root',
  setup() {
    asAlertDialogRoot();
    return (r) => r.slot();
  },
});

export default alertDialogRoot;
