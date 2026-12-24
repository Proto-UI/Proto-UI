import type { Prototype } from '@proto.ui/core';
import type { MeterPartExposes, MeterRootExposes } from '@proto.ui/prototypes-base/meter';
import meterRootProto from './root.proto';
import meterLabelProto from './label.proto';
import meterTrackProto from './track.proto';
import meterIndicatorProto from './indicator.proto';
import meterValueProto from './value.proto';
import type { ShadcnMeterPartProps, ShadcnMeterRootProps } from './types';

const meterRoot: Prototype<ShadcnMeterRootProps, MeterRootExposes> = meterRootProto as Prototype<
  ShadcnMeterRootProps,
  MeterRootExposes
>;
const meterLabel: Prototype<ShadcnMeterPartProps, MeterPartExposes> = meterLabelProto as Prototype<
  ShadcnMeterPartProps,
  MeterPartExposes
>;
const meterTrack: Prototype<ShadcnMeterPartProps, MeterPartExposes> = meterTrackProto as Prototype<
  ShadcnMeterPartProps,
  MeterPartExposes
>;
const meterIndicator: Prototype<ShadcnMeterPartProps, MeterPartExposes> =
  meterIndicatorProto as Prototype<ShadcnMeterPartProps, MeterPartExposes>;
const meterValue: Prototype<ShadcnMeterPartProps, MeterPartExposes> = meterValueProto as Prototype<
  ShadcnMeterPartProps,
  MeterPartExposes
>;

export { meterRoot, meterLabel, meterTrack, meterIndicator, meterValue };
export type { ShadcnMeterRootProps, ShadcnMeterPartProps } from './types';
export type * from '@proto.ui/prototypes-base/meter';
