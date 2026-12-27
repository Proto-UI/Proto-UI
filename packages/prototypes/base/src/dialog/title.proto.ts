import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from './authoring';

/*
 * P-BASE-DIALOG-TITLE-NO-BEHAVIOR: absence of event, open, and focus syntax is the implementation.
 */

// P-BASE-DIALOG-TITLE-AUTHORING-ENTRIES
export const asDialogTitle: AsHook<void> = defineAsHook({
  name: 'as-dialog-title',
  setup(def) {
    // P-BASE-DIALOG-TITLE-LABEL
    def.anatomy.claim(DIALOG_FAMILY, { role: 'title' });
    const accessible = asAccessible();
    accessible.part(DIALOG_FAMILY, { key: 'title' });
    accessible.nameFromContent();
  },
});

const dialogTitle = definePrototype({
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
  name: 'base-dialog-title',
  setup() {
    asDialogTitle();
    return (r) => r.slot();
  },
});

export default dialogTitle;
