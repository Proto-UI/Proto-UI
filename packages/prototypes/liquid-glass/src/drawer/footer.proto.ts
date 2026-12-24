import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerFooter } from '@proto.ui/prototypes-base/drawer/footer/proto';

const drawerFooter = definePrototype({
  name: 'liquid-glass-drawer-footer',
  setup(def) {
    asDrawerFooter();
    // Pinned action row parked at the trailing edge; same portable arbitrary
    // auto-margin the existing family-adjacent footer recipes use.
    def.rule({
      when: () => true,
      style: tw('mt-[auto] flex flex-col gap-2 p-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerFooter;
