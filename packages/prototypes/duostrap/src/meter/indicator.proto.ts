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
  name: 'duostrap-meter-indicator',
  setup(def) {
    const { status } = asMeterIndicator();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'block float-left h-full box-border w-[calc(var(--pui-percentage)*1%)] text-[12px] text-center text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] shadow-[inset_0_-1px_0_rgb(0_0_0/15%)] transition-all duration-200 ease-in-out'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    // Public Base zones select the source's success/warning/danger paints;
    // these are mutually exclusive and introduce no threshold/value owner.
    def.rule({
      when: (read) => read.get(status) === 'optimal',
      style: tw('bg-[#5eb95e_linear-gradient(#62c462,#57a957)_0_0_repeat-x]'),
    });
    def.rule({
      when: (read) => read.get(status) === 'suboptimal',
      style: tw('bg-[#faa732_linear-gradient(#fbb450,#f89406)_0_0_repeat-x]'),
    });
    def.rule({
      when: (read) => read.get(status) === 'critical',
      style: tw('bg-[#dd514c_linear-gradient(#ee5f5b,#c43c35)_0_0_repeat-x]'),
    });
    return (r) => r.slot();
  },
});

export default meterIndicator;
