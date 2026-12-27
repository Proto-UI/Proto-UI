import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asVirtualListContent } from '@proto.ui/prototypes-base/virtual-list/content/proto';

export const virtualListContent = definePrototype({
  name: 'liquid-glass-virtual-list-content',
  setup(def) {
    asVirtualListContent();
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-inherit relative'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { virtualListContent as liquidGlassVirtualListContent };
export default virtualListContent;
