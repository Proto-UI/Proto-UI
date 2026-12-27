import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterRoot } from '@proto.ui/prototypes-base/meter/root/proto';

const meterRoot = definePrototype({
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
  name: 'brutalist-meter-root',
  setup(def) {
    asMeterRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-2 font-sans font-medium text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default meterRoot;
