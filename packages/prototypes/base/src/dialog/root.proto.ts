import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupOverlayRoot } from '../behaviors/overlay-root';
import { DIALOG_CONTEXT, DIALOG_FAMILY } from './authoring';

export type DialogRoot = { open: StateHandle<boolean> };

// P-BASE-DIALOG-AUTHORING-ENTRIES
export const asDialogRoot: AsHook<DialogRoot> = defineAsHook<DialogRoot>({
  name: 'as-dialog-root',
  setup(def) {
    // P-BASE-DIALOG-ROLE-MODAL-WINDOW
    def.anatomy.claim(DIALOG_FAMILY, { role: 'root' });
    // P-BASE-DIALOG-ROOT-OWNER, P-BASE-DIALOG-PROPS, P-BASE-DIALOG-OPEN-EXPOSE,
    // P-BASE-DIALOG-OPEN-CHANGE, P-BASE-DIALOG-CONTROLLED-OWNER
    const root = setupOverlayRoot(def);
    const props = def.props.define({
      alert: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.expose.method('openDialog', root.openByMethod);
    // P-BASE-DIALOG-CONTEXT
    def.context.provide(DIALOG_CONTEXT, (read) => ({
      open: read.get(root.open),
      disabled: read.get(root.disabled),
      alert: read.get(props.alert),
      a11yLabel: read.get(root.a11yLabel),
      focusReason: read.get(root.focusReason),
    }));
    return { open: root.open };
  },
});

const dialogRoot = definePrototype({
  name: 'base-dialog-root',
  setup() {
    asDialogRoot();
    return (r) => r.slot();
  },
});

export default dialogRoot;
