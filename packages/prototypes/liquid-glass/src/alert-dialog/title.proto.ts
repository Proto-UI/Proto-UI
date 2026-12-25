import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTitle } from '@proto.ui/prototypes-base/alert-dialog/title/proto';
import { PANEL_TEXT } from '../overlay-surface';
import { TYPE_HEADLINE } from '../type-scale';

const alertDialogTitle = definePrototype({
  name: 'liquid-glass-alert-dialog-title',
  setup(def) {
    asAlertDialogTitle();
    def.rule({
      when: () => true,
      style: tw(TYPE_HEADLINE, PANEL_TEXT, 'text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTitle;
