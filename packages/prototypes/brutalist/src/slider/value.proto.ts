import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValue } from '@proto.ui/prototypes-base/slider/value/proto';

export default definePrototype({
  name: 'brutalist-slider-value',
  setup(def) {
    const { valueText } = asSliderValue();
    def.rule({
      when: () => true,
      style: tw('text-sm tabular-nums text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});
