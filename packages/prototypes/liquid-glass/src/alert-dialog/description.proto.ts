import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogDescription } from '@proto.ui/prototypes-base/alert-dialog/description/proto';

const alertDialogDescription = definePrototype({
  name: 'liquid-glass-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    def.rule({
      when: () => true,
      style: tw('text-sm leading-relaxed text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogDescription;
