import type { Prototype } from '@proto.ui/core';
import type {
  SliderPartExposes,
  SliderPartProps,
  SliderRootExposes,
  SliderRootProps,
  SliderThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import type { LiquidGlassSliderThumbProps } from './thumb.proto';
import sliderRootProto from './root.proto';
import sliderLabelProto from './label.proto';
import sliderIndicatorProto from './indicator.proto';
import sliderTrackProto from './track.proto';
import sliderThumbProto from './thumb.proto';
import sliderValueProto from './value.proto';

export const sliderRoot: Prototype<SliderRootProps, SliderRootExposes> =
  sliderRootProto as Prototype<SliderRootProps, SliderRootExposes>;
export const sliderLabel: Prototype<SliderPartProps, SliderPartExposes> =
  sliderLabelProto as Prototype<SliderPartProps, SliderPartExposes>;
export const sliderTrack: Prototype<SliderPartProps, SliderPartExposes> =
  sliderTrackProto as Prototype<SliderPartProps, SliderPartExposes>;
export const sliderIndicator: Prototype<SliderPartProps, SliderPartExposes> =
  sliderIndicatorProto as Prototype<SliderPartProps, SliderPartExposes>;
export const sliderThumb: Prototype<LiquidGlassSliderThumbProps, SliderThumbExposes> =
  sliderThumbProto as Prototype<LiquidGlassSliderThumbProps, SliderThumbExposes>;
export const sliderValue: Prototype<SliderPartProps, SliderPartExposes> =
  sliderValueProto as Prototype<SliderPartProps, SliderPartExposes>;
export type * from '@proto.ui/prototypes-base/slider';
export { default as sliderFieldThumb } from './field-thumb.proto';
export { default as sliderValuesRoot } from './values-root.proto';
export { default as sliderValuesTrack } from './values-track.proto';
export { default as sliderValuesThumb } from './values-thumb.proto';
export { default as sliderValuesIndicator } from './values-indicator.proto';
export { default as sliderValuesLabel } from './values-label.proto';
export { default as sliderValuesValue } from './values-value.proto';
export type { LiquidGlassSliderValuesThumbProps } from './values-thumb.proto';
export type { LiquidGlassSliderThumbProps };
export type { LiquidGlassSliderFieldThumbProps } from './field-thumb.proto';
