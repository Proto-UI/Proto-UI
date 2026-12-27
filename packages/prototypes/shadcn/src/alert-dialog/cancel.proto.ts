import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogButtonPaint } from './action-paint';

const alertDialogCancel = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-alert-dialog-cancel',
  setup(def) {
    const command = asAlertDialogCancel();
    def.rule({ when: () => true, style: tw('select-none') });
    setupAlertDialogButtonPaint(def, command, 'outline');
    return (r) => r.slot();
  },
});

export default alertDialogCancel;
