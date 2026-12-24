import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTitle } from '@proto.ui/prototypes-base/alert-dialog/title/proto';

const alertDialogTitle = definePrototype({
  name: 'liquid-glass-alert-dialog-title',
  setup(def) {
    asAlertDialogTitle();
    def.rule({
      when: () => true,
      style: tw('text-lg font-semibold tracking-tight text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTitle;
