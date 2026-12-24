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

export type LiquidGlassMeterTrackProps = MeterPartProps & {
  material?: 'auto' | 'opaque';
};

const meterRoot: Prototype<MeterRootProps, MeterRootExposes> = meterRootProto as Prototype<
  MeterRootProps,
  MeterRootExposes
>;
const meterLabel: Prototype<MeterPartProps, MeterPartExposes> = meterLabelProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;
const meterTrack: Prototype<LiquidGlassMeterTrackProps, MeterPartExposes> =
  meterTrackProto as Prototype<LiquidGlassMeterTrackProps, MeterPartExposes>;
const meterIndicator: Prototype<MeterPartProps, MeterPartExposes> =
  meterIndicatorProto as Prototype<MeterPartProps, MeterPartExposes>;
const meterValue: Prototype<MeterPartProps, MeterPartExposes> = meterValueProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;

export { meterRoot, meterLabel, meterTrack, meterIndicator, meterValue };
export type * from '@proto.ui/prototypes-base/meter';
