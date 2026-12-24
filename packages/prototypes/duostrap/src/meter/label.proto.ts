import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterLabel } from '@proto.ui/prototypes-base/meter/label/proto';

const meterLabel = definePrototype({
  name: 'duostrap-meter-label',
  setup(def) {
    asMeterLabel();
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] font-normal'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default meterLabel;
