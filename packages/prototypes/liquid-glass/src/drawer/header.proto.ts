import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerAcceptedSide } from '@proto.ui/prototypes-base/drawer/accepted-side/proto';
import { asDrawerHeader } from '@proto.ui/prototypes-base/drawer/header/proto';

const drawerHeader = definePrototype({
  name: 'liquid-glass-drawer-header',
  setup(def) {
    asDrawerHeader();
    const { side } = asDrawerAcceptedSide();
    def.rule({ when: () => true, style: tw('flex flex-col gap-0.5 p-4') });
    def.rule({
      when: (read) => read.get(side) === 'top' || read.get(side) === 'bottom',
      style: tw('text-center'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHeader;
