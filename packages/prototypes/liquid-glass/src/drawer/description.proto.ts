import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerDescription } from '@proto.ui/prototypes-base/drawer/description/proto';

const drawerDescription = definePrototype({
  name: 'liquid-glass-drawer-description',
  setup(def) {
    asDrawerDescription();
    def.rule({ when: () => true, style: tw('text-sm text-muted-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerDescription;
