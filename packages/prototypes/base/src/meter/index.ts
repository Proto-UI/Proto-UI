import type { AsHookCaller, Prototype } from '@proto.ui/core';
import meterRootProto, { asMeterRoot as asMeterRootProto } from './root.proto';
import meterLabelProto, { asMeterLabel as asMeterLabelProto } from './label.proto';
import meterTrackProto, { asMeterTrack as asMeterTrackProto } from './track.proto';
import meterIndicatorProto, { asMeterIndicator as asMeterIndicatorProto } from './indicator.proto';
import meterValueProto, { asMeterValue as asMeterValueProto } from './value.proto';
import type {
  MeterPartExposes,
  MeterPartProps,
  MeterRootAsHookContract,
  MeterRootExposes,
  MeterRootProps,
} from './types';

export * from './types';
export * from './shared';

export const asMeterRoot: AsHookCaller<MeterRootProps, MeterRootExposes, MeterRootAsHookContract> =
  asMeterRootProto as unknown as AsHookCaller<
    MeterRootProps,
    MeterRootExposes,
    MeterRootAsHookContract
  >;
export const meterRoot: Prototype<MeterRootProps, MeterRootExposes> = meterRootProto as Prototype<
  MeterRootProps,
  MeterRootExposes
>;

export const asMeterLabel: AsHookCaller<MeterPartProps, MeterPartExposes, MeterRootAsHookContract> =
  asMeterLabelProto as unknown as AsHookCaller<
    MeterPartProps,
    MeterPartExposes,
    MeterRootAsHookContract
  >;
export const meterLabel: Prototype<MeterPartProps, MeterPartExposes> = meterLabelProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;

export const asMeterTrack: AsHookCaller<MeterPartProps, MeterPartExposes, MeterRootAsHookContract> =
  asMeterTrackProto as unknown as AsHookCaller<
    MeterPartProps,
    MeterPartExposes,
    MeterRootAsHookContract
  >;
export const meterTrack: Prototype<MeterPartProps, MeterPartExposes> = meterTrackProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;

export const asMeterIndicator: AsHookCaller<
  MeterPartProps,
  MeterPartExposes,
  MeterRootAsHookContract
> = asMeterIndicatorProto as unknown as AsHookCaller<
  MeterPartProps,
  MeterPartExposes,
  MeterRootAsHookContract
>;
export const meterIndicator: Prototype<MeterPartProps, MeterPartExposes> =
  meterIndicatorProto as Prototype<MeterPartProps, MeterPartExposes>;

export const asMeterValue: AsHookCaller<MeterPartProps, MeterPartExposes, MeterRootAsHookContract> =
  asMeterValueProto as unknown as AsHookCaller<
    MeterPartProps,
    MeterPartExposes,
    MeterRootAsHookContract
  >;
export const meterValue: Prototype<MeterPartProps, MeterPartExposes> = meterValueProto as Prototype<
  MeterPartProps,
  MeterPartExposes
>;
