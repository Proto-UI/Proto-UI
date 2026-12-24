import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTitle } from '@proto.ui/prototypes-base/dialog/title/proto';
import { PANEL_TEXT } from '../overlay-surface';
import { TYPE_HEADLINE } from '../type-scale';

const dialogTitle = definePrototype({
  name: 'liquid-glass-dialog-title',
  setup(def) {
    asDialogTitle();
    def.rule({
      when: () => true,
      style: tw(TYPE_HEADLINE, PANEL_TEXT, 'text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTitle;
