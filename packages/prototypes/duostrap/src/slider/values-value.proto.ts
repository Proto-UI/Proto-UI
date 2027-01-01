import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesValue } from '@proto.ui/prototypes-base/slider/values-value/proto';

export default definePrototype({
  name: 'duostrap-slider-values-value',
  setup(def) {
    const { valueText } = asSliderValuesValue();
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] tabular-nums text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});
