import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

export default definePrototype({
  name: 'shadcn-tree-group',
  setup(def) {
    const { hidden, rtl } = asTreeGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground gap-1'),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('grid') });
    def.rule({ when: (read) => !read.get(rtl), style: tw('ml-2.5 border-l border-border pl-3') });
    def.rule({ when: (read) => read.get(rtl), style: tw('mr-2.5 border-r border-border pr-3') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
