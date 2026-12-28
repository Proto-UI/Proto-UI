import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const popoverRoot = definePrototype({
  name: 'shadcn-popover-root',
  setup(def) {
    asPopoverRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverRoot;
