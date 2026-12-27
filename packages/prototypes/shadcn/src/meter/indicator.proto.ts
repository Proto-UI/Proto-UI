import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterIndicator } from '@proto.ui/prototypes-base/meter/indicator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const meterIndicator = definePrototype({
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
  name: 'shadcn-meter-indicator',
  setup(def) {
    const { status } = asMeterIndicator();
    setupShadcnStyleSelection04(def, 'luma');
    def.rule({
      when: () => true,
      style: tw(
        'block h-full w-[calc(var(--pui-percentage)*1%)] transition-all duration-200 ease-in-out'
      ),
    });
    def.rule({
      when: (read) => read.get(status) !== 'suboptimal' && read.get(status) !== 'critical',
      style: tw('bg-primary'),
    });
    def.rule({
      when: (read) => read.get(status) === 'suboptimal',
      style: tw('bg-destructive/65'),
    });
    def.rule({
      when: (read) => read.get(status) === 'critical',
      style: tw('bg-destructive'),
    });
    return (r) => r.slot();
  },
});

export default meterIndicator;
