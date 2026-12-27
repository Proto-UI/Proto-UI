import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandLabel } from '@proto.ui/prototypes-base/command/label/proto';

export default definePrototype({
  name: 'liquid-glass-command-label',
  setup(def) {
    asCommandLabel();
    def.rule({
      when: () => true,
      style: tw('px-3 py-1 text-xs font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
