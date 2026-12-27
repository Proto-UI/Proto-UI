import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerDescription } from '@proto.ui/prototypes-base/drawer/description/proto';

const drawerDescription = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-drawer-description',
  setup(def) {
    asDrawerDescription();
    def.rule({
      when: () => true,
      style: tw('font-sans text-sm font-medium text-muted-foreground'),
    });
    return (r) => r.slot();
  },
});

export default drawerDescription;
