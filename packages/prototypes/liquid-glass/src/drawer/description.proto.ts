import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerDescription } from '@proto.ui/prototypes-base/drawer/description/proto';
import { TYPE_SUBHEAD } from '../type-scale';

const drawerDescription = definePrototype({
  name: 'liquid-glass-drawer-description',
  setup(def) {
    asDrawerDescription();
    def.rule({ when: () => true, style: tw(TYPE_SUBHEAD, 'text-muted-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerDescription;
