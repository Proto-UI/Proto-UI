import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

export default definePrototype({
  name: 'brutalist-tree-group',
  setup(def) {
    const { hidden, rtl } = asTreeGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground font-sans font-medium gap-1'),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('grid') });
    def.rule({ when: (read) => !read.get(rtl), style: tw('ml-3 border-l border-black pl-3') });
    def.rule({ when: (read) => read.get(rtl), style: tw('mr-3 border-r border-black pr-3') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
