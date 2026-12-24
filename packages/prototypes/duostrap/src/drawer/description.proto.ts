import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerDescription } from '@proto.ui/prototypes-base/drawer/description/proto';

const drawerDescription = definePrototype({
  name: 'duostrap-drawer-description',
  setup(def) {
    asDrawerDescription();
    def.rule({
      when: () => true,
      style: tw('m-0 mt-1 text-[14px] leading-[20px] text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerDescription;
