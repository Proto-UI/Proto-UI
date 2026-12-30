import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeGroup } from '@proto.ui/prototypes-base/tree';

/** The rows below an open row start 20px further in. */
export default definePrototype({
  name: 'liquid-glass-tree-group',
  setup(def) {
    const { hidden } = asTreeGroup();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw('min-w-0 ps-5') });
    def.rule({ when: (read) => !read.get(hidden), style: tw('block') });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw('ps-4') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
