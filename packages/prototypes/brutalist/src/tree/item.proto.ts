import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeItem } from '@proto.ui/prototypes-base/tree';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export default definePrototype({
  name: 'brutalist-tree-item',
  setup(def) {
    const { selected, hidden, disabled, hovered, focusVisible } = asTreeItem();
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full items-center gap-2 rounded-base border-2 border-transparent px-3 py-2 text-sm font-medium text-foreground cursor-pointer select-none'
      ),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    def.rule({ when: (read) => !read.get(selected), style: tw('font-sans') });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled) && !read.get(selected),
      style: tw('bg-secondary-background border-black'),
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('bg-main text-main-foreground border-black font-heading font-bold'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-default') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
