import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

/** The line runs through the middle of the arrow above it. */
export default definePrototype({
  name: 'brutalist-tree-group',
  setup(def) {
    const { hidden } = asTreeGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-col gap-1 ms-[15px] border-s-2 border-black ps-1.5'),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
