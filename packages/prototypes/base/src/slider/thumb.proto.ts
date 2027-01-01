import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupSliderThumb } from './thumb-setup';
import type { SliderThumbHookResult } from './types';
export type { SliderPartProps, SliderThumbHookResult } from './types';

export const asSliderThumb: AsHook<SliderThumbHookResult> = defineAsHook<SliderThumbHookResult>({
  name: 'as-slider-thumb',
  setup: (def) => setupSliderThumb(def, false).facts,
});

const sliderThumb = definePrototype({
  name: 'base-slider-thumb',
  setup() {
    asSliderThumb();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderThumb;
