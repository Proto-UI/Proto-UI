import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';

const popoverRoot = definePrototype({
  name: 'duostrap-popover-root',
  setup() {
    // Semantic provider only; anchored surface paint belongs to Content.
    asPopoverRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverRoot;
