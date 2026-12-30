import type { Prototype } from '@proto.ui/core';
import type {
  SliderPartExposes,
  SliderPartProps,
  SliderRootExposes,
  SliderRootProps,
  SliderThumbExposes,
  SliderFieldThumbExposes,
  SliderValuesRootProps,
  SliderValuesRootExposes,
  SliderValuesPartProps,
  SliderValuesPartExposes,
  SliderValuesThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import sliderRootProto from './root.proto';
import sliderLabelProto from './label.proto';
import sliderTrackProto from './track.proto';
import sliderIndicatorProto from './indicator.proto';
import sliderThumbProto from './thumb.proto';
import sliderValueProto from './value.proto';
import sliderFieldThumbProto from './field-thumb.proto';
import sliderValuesRootProto from './values-root.proto';
import sliderValuesTrackProto from './values-track.proto';
import sliderValuesThumbProto from './values-thumb.proto';
import sliderValuesIndicatorProto from './values-indicator.proto';
import sliderValuesLabelProto from './values-label.proto';
import sliderValuesValueProto from './values-value.proto';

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
export const sliderFieldThumb: Prototype<SliderPartProps, SliderFieldThumbExposes> =
  sliderFieldThumbProto as unknown as Prototype<SliderPartProps, SliderFieldThumbExposes>;
export const sliderValuesRoot: Prototype<SliderValuesRootProps, SliderValuesRootExposes> =
  sliderValuesRootProto as unknown as Prototype<SliderValuesRootProps, SliderValuesRootExposes>;
export const sliderValuesTrack: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesTrackProto as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export const sliderValuesThumb: Prototype<SliderValuesPartProps, SliderValuesThumbExposes> =
  sliderValuesThumbProto as unknown as Prototype<SliderValuesPartProps, SliderValuesThumbExposes>;
export const sliderValuesIndicator: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesIndicatorProto as unknown as Prototype<
    SliderValuesPartProps,
    SliderValuesPartExposes
  >;
export const sliderValuesLabel: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesLabelProto as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export const sliderValuesValue: Prototype<SliderValuesPartProps, SliderValuesPartExposes> =
  sliderValuesValueProto as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
export type * from '@proto.ui/prototypes-base/slider';
