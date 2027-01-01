import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

/** The line runs through the middle of the arrow above it. */
export default definePrototype({
  name: 'shadcn-tree-group',
  setup(def) {
    const { hidden } = asTreeGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0 flex-col gap-0.5 ms-3.5 border-s border-border ps-1.5'),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
