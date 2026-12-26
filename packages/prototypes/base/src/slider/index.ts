import type { Prototype } from '@proto.ui/core';
import type {
  SliderPartExposes,
  SliderPartProps,
  SliderRootExposes,
  SliderRootProps,
  SliderThumbExposes,
} from './types';
import sliderRootProto, { asSliderRoot } from './root.proto';
import sliderLabelProto, { asSliderLabel } from './label.proto';
import sliderTrackProto, { asSliderTrack } from './track.proto';
import sliderIndicatorProto, { asSliderIndicator } from './indicator.proto';
import sliderThumbProto, { asSliderThumb } from './thumb.proto';
import sliderValueProto, { asSliderValue } from './value.proto';

export * from './types';
export * from './field-thumb-types';
export { sliderMethod } from './shared';
export { SLIDER_CONTEXT, SLIDER_FAMILY, type SliderContext } from './authoring';
export const sliderRoot: Prototype<SliderRootProps, SliderRootExposes> =
  sliderRootProto as Prototype<SliderRootProps, SliderRootExposes>;
export const sliderLabel: Prototype<SliderPartProps, SliderPartExposes> =
  sliderLabelProto as Prototype<SliderPartProps, SliderPartExposes>;
export const sliderTrack: Prototype<SliderPartProps, SliderPartExposes> =
  sliderTrackProto as Prototype<SliderPartProps, SliderPartExposes>;
export const sliderIndicator: Prototype<SliderPartProps, SliderPartExposes> =
  sliderIndicatorProto as Prototype<SliderPartProps, SliderPartExposes>;
export const sliderThumb: Prototype<SliderPartProps, SliderThumbExposes> =
  sliderThumbProto as Prototype<SliderPartProps, SliderThumbExposes>;
export const sliderValue: Prototype<SliderPartProps, SliderPartExposes> =
  sliderValueProto as Prototype<SliderPartProps, SliderPartExposes>;
export {
  asSliderRoot,
  asSliderLabel,
  asSliderTrack,
  asSliderIndicator,
  asSliderThumb,
  asSliderValue,
};
export { default as sliderFieldThumb, asSliderFieldThumb } from './field-thumb.proto';

export * from './values-types';
export * from './values-shared';
export { default as sliderValuesRoot, asSliderValuesRoot } from './values-root.proto';
export { default as sliderValuesTrack, asSliderValuesTrack } from './values-track.proto';
export { default as sliderValuesThumb, asSliderValuesThumb } from './values-thumb.proto';
export {
  default as sliderValuesIndicator,
  asSliderValuesIndicator,
} from './values-indicator.proto';
export { default as sliderValuesLabel, asSliderValuesLabel } from './values-label.proto';
export { default as sliderValuesValue, asSliderValuesValue } from './values-value.proto';
