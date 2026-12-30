import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asContextMenuRoot } from '@proto.ui/prototypes-base/context-menu';

export default definePrototype({
  name: 'brutalist-context-menu-root',
  setup(def) {
    asContextMenuRoot();
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 flex-wrap items-center gap-1'),
    });
    return (r) => r.slot();
  },
});
