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
        'flex-1 box-border w-full min-w-0 min-h-9 items-center gap-2 rounded-[3px] border-2 border-transparent py-1 ps-[26px] pe-2 text-start text-sm font-sans font-medium text-foreground cursor-pointer select-none'
      ),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled) && !read.get(selected),
      style: tw('bg-main/20'),
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('bg-main text-main-foreground border-black'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-default') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
