import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerDescription } from '@proto.ui/prototypes-base/drawer/description/proto';

const drawerDescription = definePrototype({
  name: 'brutalist-drawer-description',
  setup(def) {
    asDrawerDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans text-sm font-medium text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerDescription;
