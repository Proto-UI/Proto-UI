import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableRoot } from '@proto.ui/prototypes-base/resizable/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-resizable-root',
  setup(def) {
    asResizableRoot();
    setupShadcnStyleScope04(def);
    // Both pinned upstream groups use flex h-full w-full. Borders and panel
    // padding belong to their examples, not to the Resizable primitive.
    def.rule({ when: () => true, style: tw('h-full w-full') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
