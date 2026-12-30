import { definePrototype, tw, type ContextKey } from '@proto.ui/core/authoring';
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
    const group = def.context.consume(
      SLIDER_VALUES_CONTEXT as never as ContextKey<SliderValuesContext>
    );
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] tabular-nums text-muted-foreground'),
    });
    return (r) => {
      const values = r.get(group).values;
      let text = '';
      for (let i = 0; i < values.length; i++) {
        if (i > 0) text += ', ';
        text += `${values[i]}`;
      }
      return r.el('div', {}, [text]);
    };
  },
});
