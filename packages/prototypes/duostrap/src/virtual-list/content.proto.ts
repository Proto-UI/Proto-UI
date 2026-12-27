import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asVirtualListContent } from '@proto.ui/prototypes-base/virtual-list/content/proto';

export const virtualListContent = definePrototype({
  name: 'duostrap-virtual-list-content',
  setup(def) {
    asVirtualListContent();
    def.rule({
      when: () => true,
      style: tw('relative min-w-0 min-h-0 text-inherit'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { virtualListContent as duostrapVirtualListContent };
export default virtualListContent;
