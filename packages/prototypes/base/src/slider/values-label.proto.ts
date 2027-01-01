import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SLIDER_VALUES_FAMILY } from './values-authoring';
import { projectSliderValuesPart, setupSliderValuesPart } from './values-part';
import type { SliderValuesPartHookResult } from './values-types';

export const asSliderValuesLabel: AsHook<SliderValuesPartHookResult> =
  defineAsHook<SliderValuesPartHookResult>({
    name: 'as-slider-values-label',
    setup(def) {
      const part = setupSliderValuesPart(def, 'label');
      asAccessible().part(SLIDER_VALUES_FAMILY, { key: 'label' });
      return part.facts;
    },
    projectHandle: (captured) => projectSliderValuesPart(captured),
  });

const sliderValuesLabel = definePrototype({
  name: 'base-slider-values-label',
  setup() {
    asSliderValuesLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderValuesLabel;
