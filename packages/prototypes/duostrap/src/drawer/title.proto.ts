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
  name: 'duostrap-drawer-title',
  setup(def) {
    asDrawerTitle();
    def.rule({
      when: () => true,
      style: tw('text-foreground m-0 text-[24.5px] font-bold leading-[30px]'),
    });
    return (r) => r.slot();
  },
});

export default drawerTitle;
