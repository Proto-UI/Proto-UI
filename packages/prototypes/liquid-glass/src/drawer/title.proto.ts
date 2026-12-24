import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';

const drawerTitle = definePrototype({
  name: 'liquid-glass-drawer-title',
  setup(def) {
    asDrawerTitle();
    def.rule({ when: () => true, style: tw('text-lg font-semibold') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTitle;
