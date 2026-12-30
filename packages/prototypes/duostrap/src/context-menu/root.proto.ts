import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asContextMenuRoot } from '@proto.ui/prototypes-base/context-menu';

export default definePrototype({
  name: 'duostrap-context-menu-root',
  setup(def) {
    asContextMenuRoot();
    def.rule({ when: () => true, style: tw('relative inline-block min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
