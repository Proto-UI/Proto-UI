import type { Prototype } from '@proto.ui/core';
import type {
  SliderFieldThumbExposes,
  SliderPartExposes,
  SliderRootExposes,
  SliderThumbExposes,
  SliderValuesPartExposes,
  SliderValuesRootExposes,
  SliderValuesThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import type { ShadcnSliderRootProps, ShadcnSliderPartProps } from './scalar-visual';
import type { ShadcnSliderValuesPartProps, ShadcnSliderValuesRootProps } from './values-visual';
import sliderFieldThumbProto from './field-thumb.proto';
import sliderValuesRootProto from './values-root.proto';
import sliderValuesTrackProto from './values-track.proto';
import sliderValuesThumbProto from './values-thumb.proto';
import sliderValuesIndicatorProto from './values-indicator.proto';
import sliderValuesLabelProto from './values-label.proto';
import sliderValuesValueProto from './values-value.proto';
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
export const sliderFieldThumb = sliderFieldThumbProto as unknown as Prototype<
  ShadcnSliderPartProps,
  SliderFieldThumbExposes
>;
export const sliderValuesRoot = sliderValuesRootProto as unknown as Prototype<
  ShadcnSliderValuesRootProps,
  SliderValuesRootExposes
>;
export const sliderValuesTrack = sliderValuesTrackProto as unknown as Prototype<
  ShadcnSliderValuesPartProps,
  SliderValuesPartExposes
>;
export const sliderValuesThumb = sliderValuesThumbProto as unknown as Prototype<
  ShadcnSliderValuesPartProps,
  SliderValuesThumbExposes
>;
export const sliderValuesIndicator = sliderValuesIndicatorProto as unknown as Prototype<
  ShadcnSliderValuesPartProps,
  SliderValuesPartExposes
>;
export const sliderValuesLabel = sliderValuesLabelProto as unknown as Prototype<
  ShadcnSliderValuesPartProps,
  SliderValuesPartExposes
>;
export const sliderValuesValue = sliderValuesValueProto as unknown as Prototype<
  ShadcnSliderValuesPartProps,
  SliderValuesPartExposes
>;
export type { ShadcnSliderValuesPartProps, ShadcnSliderValuesRootProps } from './values-visual';
