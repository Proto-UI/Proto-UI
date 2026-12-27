import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterIndicator } from '@proto.ui/prototypes-base/meter/indicator/proto';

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
  name: 'liquid-glass-meter-indicator',
  setup(def) {
    const { status } = asMeterIndicator();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'block h-full w-[calc(var(--pui-percentage)*1%)] rounded-full transition-all duration-200 ease-in-out'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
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
