import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesValue } from '@proto.ui/prototypes-base/slider/values-value/proto';

export default definePrototype({
  name: 'shadcn-slider-values-value',
  setup(def) {
    const { valueText } = asSliderValuesValue();
    // Preserve Base's sorted-display text, not the caller's Value slot.
    def.rule({ when: () => true, style: tw('text-sm tabular-nums text-muted-foreground') });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});
