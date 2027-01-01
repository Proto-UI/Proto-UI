import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { projectSliderValuesPart, setupSliderValuesPart } from './values-part';
import type { SliderValuesPartHookResult } from './values-types';

export const asSliderValuesIndicator: AsHook<SliderValuesPartHookResult> =
  defineAsHook<SliderValuesPartHookResult>({
    name: 'as-slider-values-indicator',
    setup(def) {
      const part = setupSliderValuesPart(def, 'indicator');
      asAccessible().tree({ hidden: true });
      return part.facts;
    },
    projectHandle: (captured) => projectSliderValuesPart(captured),
  });

const sliderValuesIndicator = definePrototype({
  name: 'base-slider-values-indicator',
  setup() {
    asSliderValuesIndicator();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderValuesIndicator;
