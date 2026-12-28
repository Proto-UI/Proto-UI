import type { Prototype } from '@proto.ui/core';
import type {
  SliderPartExposes,
  SliderRootExposes,
  SliderThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import type { ShadcnSliderRootProps, ShadcnSliderPartProps } from './scalar-visual';
import sliderRootProto from './root.proto';
import sliderLabelProto from './label.proto';
import sliderIndicatorProto from './indicator.proto';
import sliderTrackProto from './track.proto';
import sliderThumbProto from './thumb.proto';
import sliderValueProto from './value.proto';

export const sliderRoot: Prototype<ShadcnSliderRootProps, SliderRootExposes> =
  sliderRootProto as Prototype<ShadcnSliderRootProps, SliderRootExposes>;
export const sliderLabel: Prototype<ShadcnSliderPartProps, SliderPartExposes> =
  sliderLabelProto as Prototype<ShadcnSliderPartProps, SliderPartExposes>;
export const sliderTrack: Prototype<ShadcnSliderPartProps, SliderPartExposes> =
  sliderTrackProto as Prototype<ShadcnSliderPartProps, SliderPartExposes>;
export const sliderIndicator: Prototype<ShadcnSliderPartProps, SliderPartExposes> =
  sliderIndicatorProto as Prototype<ShadcnSliderPartProps, SliderPartExposes>;
export const sliderThumb: Prototype<ShadcnSliderPartProps, SliderThumbExposes> =
  sliderThumbProto as Prototype<ShadcnSliderPartProps, SliderThumbExposes>;
export const sliderValue: Prototype<ShadcnSliderPartProps, SliderPartExposes> =
  sliderValueProto as Prototype<ShadcnSliderPartProps, SliderPartExposes>;
export type { ShadcnSliderRootProps, ShadcnSliderPartProps } from './scalar-visual';
export type * from '@proto.ui/prototypes-base/slider';
export { default as sliderFieldThumb } from './field-thumb.proto';
export { default as sliderValuesRoot } from './values-root.proto';
export { default as sliderValuesTrack } from './values-track.proto';
export { default as sliderValuesThumb } from './values-thumb.proto';
export { default as sliderValuesIndicator } from './values-indicator.proto';
export { default as sliderValuesLabel } from './values-label.proto';
export { default as sliderValuesValue } from './values-value.proto';
export type { ShadcnSliderValuesRootProps } from './values-root.proto';
export type { ShadcnSliderValuesPartProps } from './values-visual';
