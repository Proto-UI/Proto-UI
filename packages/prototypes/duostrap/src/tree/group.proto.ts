import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

export default definePrototype({
  name: 'duostrap-tree-group',
  setup(def) {
    const { hidden, rtl } = asTreeGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0 m-0'),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('block') });
    def.rule({ when: (read) => !read.get(rtl), style: tw('pl-[15px]') });
    def.rule({ when: (read) => read.get(rtl), style: tw('pr-[15px]') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
