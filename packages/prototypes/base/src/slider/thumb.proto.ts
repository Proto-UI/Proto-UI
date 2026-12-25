import type { SliderThumbExposes } from './types';
import type { ObservedStateHandle, State } from '@proto.ui/core';
import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { setupSliderPart } from './part-setup';
import type { SliderPartProps } from './types';
const setup = (def: DefHandle<SliderPartProps>) => setupSliderPart(def, 'thumb');
export const asSliderThumb = defineAsHook<
  SliderPartProps,
  SliderThumbExposes,
  {
    state: {
      value: State<number>;
      percentage: State<number>;
      displayPercentage: State<number>;
      disabled: State<boolean>;
      readOnly: State<boolean>;
      orientation: State<string>;
      direction: State<string>;
      focusVisible: ObservedStateHandle<boolean, SliderPartProps>;
      hovered: State<boolean>;
      pressed: ObservedStateHandle<boolean, SliderPartProps>;
    };
  }
>({ name: 'as-slider-thumb', setup });
export default definePrototype<SliderPartProps, SliderThumbExposes>({
  name: 'base-slider-thumb',
  setup,
});
