import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SLIDER_FAMILY } from './authoring';
import { setupSliderFacts } from './part';
import type { SliderPartHookResult } from './types';

export const asSliderIndicator: AsHook<SliderPartHookResult> = defineAsHook<SliderPartHookResult>({
  name: 'as-slider-indicator',
  setup(def) {
    def.anatomy.claim(SLIDER_FAMILY, { role: 'indicator' });
    asAccessible().tree({ hidden: true });
    return setupSliderFacts(def);
  },
});

const sliderIndicator = definePrototype({
  name: 'base-slider-indicator',
  setup() {
    asSliderIndicator();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderIndicator;
