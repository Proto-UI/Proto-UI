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
import meterIndicator from './indicator.proto';
import meterValueProto from './value.proto';

const meterRoot = meterRootProto as Prototype<MeterRootProps, MeterRootExposes>;
const meterLabel = meterLabelProto as Prototype<MeterPartProps, MeterPartExposes>;
const meterTrack = meterTrackProto as Prototype<MeterPartProps, MeterPartExposes>;
const meterValue = meterValueProto as Prototype<MeterPartProps, MeterPartExposes>;

export { meterRoot, meterLabel, meterTrack, meterIndicator, meterValue };
export type * from '@proto.ui/prototypes-base/meter';
