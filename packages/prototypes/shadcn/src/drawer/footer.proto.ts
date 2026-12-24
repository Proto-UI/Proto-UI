import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerFooter } from '@proto.ui/prototypes-base/drawer/footer/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const drawerFooter = definePrototype({
  name: 'shadcn-drawer-footer',
  setup(def) {
    asDrawerFooter();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    // New York mt-auto; existing portable arbitrary spacing expresses the same auto margin.
    def.rule({
      when: () => true,
      style: tw('mt-[auto] flex flex-col gap-2 p-4'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerFooter;
