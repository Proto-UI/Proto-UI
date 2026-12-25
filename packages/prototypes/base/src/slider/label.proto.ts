import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SLIDER_FAMILY } from './authoring';
import { setupSliderFacts } from './part';
import type { SliderPartHookResult } from './types';

export const asSliderLabel: AsHook<SliderPartHookResult> = defineAsHook<SliderPartHookResult>({
  name: 'as-slider-label',
  setup(def) {
    def.anatomy.claim(SLIDER_FAMILY, { role: 'label' });
    asAccessible().part(SLIDER_FAMILY, { key: 'label' });
    return setupSliderFacts(def);
  },
});

const sliderLabel = definePrototype({
  name: 'base-slider-label',
  setup() {
    asSliderLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderLabel;
