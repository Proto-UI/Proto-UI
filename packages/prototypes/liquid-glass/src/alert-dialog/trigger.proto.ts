import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogTrigger } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupGlassTrigger } from '../popover/command-paint';

const alertDialogTrigger = definePrototype({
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTrigger;
