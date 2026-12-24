import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';

const drawerTitle = definePrototype({
  name: 'duostrap-drawer-title',
  setup(def) {
    asDrawerTitle();
    def.rule({
      when: () => true,
      style: tw('text-foreground m-0 text-[24.5px] font-bold leading-[30px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTitle;
