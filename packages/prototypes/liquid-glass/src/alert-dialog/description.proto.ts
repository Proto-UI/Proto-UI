import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogDescription } from '@proto.ui/prototypes-base/alert-dialog/description/proto';
import { PANEL_TEXT } from '../overlay-surface';
import { TYPE_SUBHEAD } from '../type-scale';

const alertDialogDescription = definePrototype({
  name: 'liquid-glass-alert-dialog-description',
  setup(def) {
    asAlertDialogDescription();
    def.rule({
      when: () => true,
      style: tw(TYPE_SUBHEAD, PANEL_TEXT, 'text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogDescription;
