import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogDescription } from '@proto.ui/prototypes-base/dialog/description/proto';

const dialogDescription = definePrototype({
  name: 'liquid-glass-dialog-description',
  setup(def) {
    asDialogDescription();
    def.rule({
      when: () => true,
      style: tw('text-sm leading-relaxed text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogDescription;
