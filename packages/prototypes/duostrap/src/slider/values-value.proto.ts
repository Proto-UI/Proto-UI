import { definePrototype, tw, type ContextKey, type Prototype } from '@proto.ui/core/authoring';
import {
  asSliderValuesValue,
  SLIDER_VALUES_CONTEXT,
  type SliderValuesContext,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';

export default definePrototype({
  name: 'duostrap-slider-values-value',
  setup(def) {
    asSliderValuesValue();
    const group = def.context.consume(SLIDER_VALUES_CONTEXT as ContextKey<SliderValuesContext>);
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] tabular-nums text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(group).values.join(', ')]);
  },
}) as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
