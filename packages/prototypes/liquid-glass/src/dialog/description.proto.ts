import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogDescription } from '@proto.ui/prototypes-base/dialog/description/proto';
import { PANEL_TEXT } from '../overlay-surface';
import { TYPE_SUBHEAD } from '../type-scale';

const dialogDescription = definePrototype({
  name: 'liquid-glass-dialog-description',
  setup(def) {
    asDialogDescription();
    def.rule({
      when: () => true,
      style: tw(TYPE_SUBHEAD, PANEL_TEXT, 'text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogDescription;
