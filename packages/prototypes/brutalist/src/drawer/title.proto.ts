import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';

const drawerTitle = definePrototype({
  name: 'brutalist-drawer-title',
  setup(def) {
    asDrawerTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading text-lg font-bold leading-none tracking-tight text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTitle;
