import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerHeader, drawerHeaderSide } from '@proto.ui/prototypes-base/drawer/header/proto';

const drawerHeader = definePrototype({
  name: 'liquid-glass-drawer-header',
  setup(def) {
    asDrawerHeader();
    const side = drawerHeaderSide(def);
    def.rule({ when: () => true, style: tw('flex flex-col gap-0.5 p-4') });
    def.rule({
      when: (read) => read.get(side) === 'top' || read.get(side) === 'bottom',
      style: tw('text-center'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHeader;
