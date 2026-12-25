import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';

const popoverRoot = definePrototype({
  name: 'liquid-glass-popover-root',
  setup() {
    asPopoverRoot();
    return (r) => r.el('div', { style: tw('relative inline-flex min-w-0') }, [r.slot()]);
  },
});

export default popoverRoot;
