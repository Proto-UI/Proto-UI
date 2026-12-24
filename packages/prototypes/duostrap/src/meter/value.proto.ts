import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterValue } from '@proto.ui/prototypes-base/meter/value/proto';

const meterValue = definePrototype({
  name: 'duostrap-meter-value',
  setup(def) {
    const { valueText } = asMeterValue();
    def.rule({
      when: () => true,
      style: tw('ms-auto text-[14px] leading-[20px] font-normal tabular-nums text-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});

export default meterValue;
