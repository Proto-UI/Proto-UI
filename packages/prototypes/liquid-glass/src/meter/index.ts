import type { Prototype } from '@proto.ui/core';
import type {
  MeterPartExposes,
  MeterPartProps,
  MeterRootExposes,
  MeterRootProps,
} from '@proto.ui/prototypes-base/meter';
import meterRootProto from './root.proto';
import meterLabelProto from './label.proto';
import meterTrackProto from './track.proto';
import meterIndicatorProto from './indicator.proto';
import meterValueProto from './value.proto';

type LiquidGlassMeterTrackProps = MeterPartProps & {
  material?: 'auto' | 'opaque';
};

export const meterRoot: Prototype<MeterRootProps, MeterRootExposes> = meterRootProto as Prototype<
  MeterRootProps,
  MeterRootExposes
>;
export const meterLabel: Prototype<MeterPartProps, MeterPartExposes> = meterLabelProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;
export const meterTrack: Prototype<LiquidGlassMeterTrackProps, MeterPartExposes> =
  meterTrackProto as Prototype<LiquidGlassMeterTrackProps, MeterPartExposes>;
export const meterIndicator: Prototype<MeterPartProps, MeterPartExposes> =
  meterIndicatorProto as Prototype<MeterPartProps, MeterPartExposes>;
export const meterValue: Prototype<MeterPartProps, MeterPartExposes> = meterValueProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;
export type * from '@proto.ui/prototypes-base/meter';
