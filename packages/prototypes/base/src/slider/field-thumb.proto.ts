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
    asHooks: { 'as-field-control': import('../field').FieldControlBindingHandles };
  }
>({ name: 'as-slider-field-thumb', setup });
export default definePrototype<SliderPartProps, SliderFieldThumbExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-slider-field-thumb',
  setup,
});
