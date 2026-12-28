import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandGroup } from '@proto.ui/prototypes-base/command/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-command-group',
  setup(def) {
    asCommandGroup();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('overflow-hidden text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
