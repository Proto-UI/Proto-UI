import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerFooter } from '@proto.ui/prototypes-base/drawer/footer/proto';

const drawerFooter = definePrototype({
  name: 'brutalist-drawer-footer',
  setup(def) {
    asDrawerFooter();
    def.rule({
      when: () => true,
      style: tw('mt-[auto] flex flex-col gap-2 pt-2 font-sans'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerFooter;
