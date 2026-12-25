import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const popoverRoot = definePrototype({
  name: 'shadcn-popover-root',
  setup(def) {
    asPopoverRoot();
    setupShadcnStyleScope04(def);
    return (r) => r.el('div', { style: tw('relative inline-flex min-w-0') }, [r.slot()]);
  },
});

export default popoverRoot;
