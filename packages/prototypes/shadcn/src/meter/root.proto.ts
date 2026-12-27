import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterRoot } from '@proto.ui/prototypes-base/meter/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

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
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-meter-root',
  setup(def) {
    asMeterRoot();
    setupShadcnStyleScope04(def);
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-2 text-foreground'),
    });
    return (r) => r.slot();
  },
});

export default meterRoot;
