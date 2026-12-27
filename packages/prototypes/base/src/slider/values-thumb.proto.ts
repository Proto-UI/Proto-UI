import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { setupSliderValuesPart } from './values-part-setup';
import type {
  SliderValuesPartProps,
  SliderValuesThumbExposes,
  SliderValuesThumbAsHookContract,
} from './values-types';
const setup = (def: DefHandle<SliderValuesPartProps>) => setupSliderValuesPart(def, 'thumb');
export const asSliderValuesThumb = defineAsHook<
  SliderValuesPartProps,
  SliderValuesThumbExposes,
  SliderValuesThumbAsHookContract
>({ name: 'as-slider-values-thumb', setup });
export default definePrototype<SliderValuesPartProps, SliderValuesThumbExposes>({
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
  name: 'base-slider-values-thumb',
  setup,
});
