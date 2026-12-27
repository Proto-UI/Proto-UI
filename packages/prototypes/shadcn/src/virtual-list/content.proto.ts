import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asVirtualListContent } from '@proto.ui/prototypes-base/virtual-list/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export const virtualListContent = definePrototype({
  name: 'shadcn-virtual-list-content',
  setup(def) {
    asVirtualListContent();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground relative'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { virtualListContent as shadcnVirtualListContent };
export default virtualListContent;
