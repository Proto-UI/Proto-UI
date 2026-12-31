import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

/** The rows below an open row start 20px further in. */
export default definePrototype({
  name: 'duostrap-tree-group',
  setup(def) {
    const { hidden } = asTreeGroup();
    def.rule({ when: () => true, style: tw('min-w-0 flex-col m-0 ps-5') });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
