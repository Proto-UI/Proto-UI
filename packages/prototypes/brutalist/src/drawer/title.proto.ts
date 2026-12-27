import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerTitle } from '@proto.ui/prototypes-base/drawer/title/proto';

const drawerTitle = definePrototype({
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
  name: 'brutalist-drawer-title',
  setup(def) {
    asDrawerTitle();
    def.rule({
      when: () => true,
      style: tw('font-heading text-lg font-bold leading-none tracking-tight text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default drawerTitle;
