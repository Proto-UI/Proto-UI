import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizablePanel } from '@proto.ui/prototypes-base/resizable/panel/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-resizable-panel',
  setup(def) {
    asResizablePanel();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    // Base gives the panel its share of the group; clip what does not fit, so that narrow or
    // collapsed panels do not flash scrollbars.
    def.rule({ when: () => true, style: tw('overflow-hidden') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
