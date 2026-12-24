import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogDescription } from '@proto.ui/prototypes-base/alert-dialog/description/proto';

const alertDialogDescription = definePrototype({
  name: 'brutalist-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans font-medium text-sm text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogDescription;
