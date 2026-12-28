import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandGroup } from '@proto.ui/prototypes-base/command/group/proto';

export default definePrototype({
  name: 'liquid-glass-command-group',
  setup(def) {
    asCommandGroup();
    def.rule({ when: () => true, style: tw('overflow-hidden text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
