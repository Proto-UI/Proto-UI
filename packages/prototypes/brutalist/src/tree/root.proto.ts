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
        'shadow-[4px_4px_0_0_#000] min-w-0 max-w-full flex flex-col gap-1.5 p-3'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
