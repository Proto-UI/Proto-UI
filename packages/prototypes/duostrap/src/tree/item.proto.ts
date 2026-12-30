import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeItem } from '@proto.ui/prototypes-base/tree';

export default definePrototype({
  name: 'duostrap-tree-item',
  setup(def) {
    const { selected, hidden, disabled, hovered, focused, focusVisible } = asTreeItem();
    def.rule({
      when: () => true,
      style: tw('min-w-0 rounded-[3px] px-[10px] py-[3px] no-underline cursor-pointer select-none'),
    });
    // The slot may hold a nested Group, so the row is a block and not a flex row.
    def.rule({ when: (read) => !read.get(hidden), style: tw('block') });
    def.rule({
      when: (read) => !read.get(selected),
      style: tw('text-paint-[#08c_0_1px_0_rgb(255_255_255/50%)]'),
    });
    def.rule({
      when: (read) =>
        !read.get(selected) && !read.get(disabled) && (read.get(hovered) || read.get(focused)),
      style: tw('bg-[#eee]'),
    });
    def.rule({
      when: (read) => read.get(selected) && !read.get(disabled),
      style: tw('bg-[#08c] text-paint-[#fff_0_-1px_0_rgb(0_0_0/20%)]'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-[#eee] text-[#999] cursor-default'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring forced-colors-focus-outline'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
