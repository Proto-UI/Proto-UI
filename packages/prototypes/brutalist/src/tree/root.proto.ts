import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeRoot } from '@proto.ui/prototypes-base/tree';
import { BRUTALIST_PANEL_TOKENS } from '../style';

export default definePrototype({
  name: 'brutalist-tree-root',
  setup(def) {
    asTreeRoot();
    def.rule({
      when: () => true,
      style: tw(
        BRUTALIST_PANEL_TOKENS,
        'bg-secondary-background',
        'shadow-[4px_4px_0_0_#000] w-full min-w-0 box-border flex flex-col gap-1 p-1.5'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
