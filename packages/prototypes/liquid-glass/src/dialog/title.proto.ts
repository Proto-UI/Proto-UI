import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogTitle } from '@proto.ui/prototypes-base/dialog/title/proto';

const dialogTitle = definePrototype({
  name: 'liquid-glass-dialog-title',
  setup(def) {
    asDialogTitle();
    def.rule({
      when: () => true,
      style: tw('text-lg font-semibold tracking-tight text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTitle;
