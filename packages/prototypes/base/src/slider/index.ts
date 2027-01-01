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

import sliderValuesRootProto, { asSliderValuesRoot } from './values-root.proto';
import sliderValuesTrackProto, { asSliderValuesTrack } from './values-track.proto';
import sliderValuesThumbProto, { asSliderValuesThumb } from './values-thumb.proto';
import sliderValuesIndicatorProto, { asSliderValuesIndicator } from './values-indicator.proto';
import sliderValuesLabelProto, { asSliderValuesLabel } from './values-label.proto';
import sliderValuesValueProto, { asSliderValuesValue } from './values-value.proto';
import type {
  SliderValuesPartExposes,
  SliderValuesPartProps,
  SliderValuesRootExposes,
  SliderValuesRootProps,
  SliderValuesThumbExposes,
} from './values-types';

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
export * from './values-authoring';
export const sliderValuesRoot: Prototype<SliderValuesRootProps, SliderValuesRootExposes> =
  sliderValuesRootProto as Prototype<SliderValuesRootProps, SliderValuesRootExposes>;
export const sliderValuesTrack: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesTrackProto as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export const sliderValuesThumb: Prototype<SliderValuesPartProps, SliderValuesThumbExposes> =
  sliderValuesThumbProto as Prototype<SliderValuesPartProps, SliderValuesThumbExposes>;
export const sliderValuesIndicator: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesIndicatorProto as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export const sliderValuesLabel: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesLabelProto as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export const sliderValuesValue: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesValueProto as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export {
  asSliderValuesRoot,
  asSliderValuesTrack,
  asSliderValuesThumb,
  asSliderValuesIndicator,
  asSliderValuesLabel,
  asSliderValuesValue,
};
