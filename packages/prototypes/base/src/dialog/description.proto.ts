import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from './authoring';

// P-BASE-DIALOG-DESCRIPTION-AUTHORING-ENTRIES
export const asDialogDescription: AsHook<void> = defineAsHook({
  name: 'as-dialog-description',
  setup(def) {
    // P-BASE-DIALOG-DESCRIPTION-RELATION
    def.anatomy.claim(DIALOG_FAMILY, { role: 'description' });
    asAccessible().part(DIALOG_FAMILY, { key: 'description' });
  },
});

const dialogDescription = definePrototype({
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
  name: 'base-dialog-description',
  setup() {
    asDialogDescription();
    return (r) => r.slot();
  },
});

export default dialogDescription;
