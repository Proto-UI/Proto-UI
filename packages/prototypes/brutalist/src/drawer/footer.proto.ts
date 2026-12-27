import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerFooter } from '@proto.ui/prototypes-base/drawer/footer/proto';

const drawerFooter = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-drawer-footer',
  setup(def) {
    asDrawerFooter();
    def.rule({
      when: () => true,
      style: tw('mt-[auto] flex flex-col gap-2 pt-2 font-sans'),
    });
    return (r) => r.slot();
  },
});

export default drawerFooter;
