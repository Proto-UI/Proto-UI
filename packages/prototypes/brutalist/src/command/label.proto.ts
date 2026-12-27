import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandLabel } from '@proto.ui/prototypes-base/command/label/proto';

export default definePrototype({
  name: 'brutalist-command-label',
  setup(def) {
    asCommandLabel();
    def.rule({
      when: () => true,
      style: tw('px-2 py-1.5 text-xs font-heading font-bold uppercase'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
