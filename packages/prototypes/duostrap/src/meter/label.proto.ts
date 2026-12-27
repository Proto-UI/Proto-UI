import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterLabel } from '@proto.ui/prototypes-base/meter/label/proto';

const meterLabel = definePrototype({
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
  name: 'duostrap-meter-label',
  setup(def) {
    asMeterLabel();
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] font-normal'),
    });
    return (r) => r.slot();
  },
});

export default meterLabel;
