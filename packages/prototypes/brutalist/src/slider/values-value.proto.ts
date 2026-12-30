import type { Prototype } from '../transition/base-bridge';
import type { SliderValuesPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw, type ContextKey } from '@proto.ui/core/authoring';
import {
  asSliderValuesValue,
  SLIDER_VALUES_CONTEXT,
  type SliderValuesContext,
} from '@proto.ui/prototypes-base/slider';
export default definePrototype({
  name: 'brutalist-slider-values-value',
  setup(def) {
    asSliderValuesValue();
    const group = def.context.consume(SLIDER_VALUES_CONTEXT as ContextKey<SliderValuesContext>);
    def.rule({
      when: () => true,
      style: tw('text-sm tabular-nums text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(group).values.join(', ')]);
  },
}) as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
