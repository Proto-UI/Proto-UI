import type { SliderFieldThumbExposes } from './field-thumb-types';
import type { ObservedStateHandle, State } from '@proto.ui/core';
import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { setupSliderFieldThumb } from './field-thumb-setup';
import type { SliderPartProps } from './types';
const setup = (def: DefHandle<SliderPartProps>) => setupSliderFieldThumb(def);
export const asSliderFieldThumb = defineAsHook<
  SliderPartProps,
  SliderFieldThumbExposes,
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
      pressed: State<boolean>;
    };
    asHooks: { 'as-field-control': Pick<import('../field').FieldControlBindingHandles, 'state'> };
  }
>({ name: 'as-slider-field-thumb', setup });
export default definePrototype<SliderPartProps, SliderFieldThumbExposes>({
  name: 'base-slider-field-thumb',
  setup,
});
