import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';
import { TYPE_HEADLINE } from '../type-scale';

const drawerTitle = definePrototype({
  name: 'liquid-glass-drawer-title',
  setup(def) {
    asDrawerTitle();
    def.rule({ when: () => true, style: tw(TYPE_HEADLINE) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTitle;
