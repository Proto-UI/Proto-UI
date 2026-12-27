import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogTrigger } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupGlassTrigger } from '../popover/command-paint';

const alertDialogTrigger = definePrototype({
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
  name: 'liquid-glass-alert-dialog-trigger',
  setup(def) {
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent', 'destructive'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupGlassTrigger(def, asAlertDialogTrigger(), props.variant);
    return (r) => r.slot();
  },
});

export default alertDialogTrigger;
