import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerHeader, drawerHeaderSide } from '@proto.ui/prototypes-base/drawer/header/proto';

const drawerHeader = definePrototype({
  name: 'brutalist-drawer-header',
  setup(def) {
    asDrawerHeader();
    const side = drawerHeaderSide(def);
    def.rule({ when: () => true, style: tw('flex flex-col gap-1.5 font-sans') });
    def.rule({
      when: (read) => read.get(side) === 'top' || read.get(side) === 'bottom',
      style: tw('text-center'),
    });
    def.rule({
      when: (read) => read.get(side) === 'left' || read.get(side) === 'right',
      style: tw('text-start'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHeader;
