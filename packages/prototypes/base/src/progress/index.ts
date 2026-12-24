import type { AsHookCaller, Prototype } from '@proto.ui/core';
import progressRootProto, { asProgressRoot as asProgressRootProto } from './root.proto';
import progressLabelProto, { asProgressLabel as asProgressLabelProto } from './label.proto';
import progressTrackProto, { asProgressTrack as asProgressTrackProto } from './track.proto';
import progressIndicatorProto, {
  asProgressIndicator as asProgressIndicatorProto,
} from './indicator.proto';
import progressValueProto, { asProgressValue as asProgressValueProto } from './value.proto';
import type {
  ProgressPartExposes,
  ProgressPartProps,
  ProgressRootAsHookContract,
  ProgressRootExposes,
  ProgressRootProps,
} from './types';

export * from './types';
export * from './shared';

export const asProgressRoot: AsHookCaller<
  ProgressRootProps,
  ProgressRootExposes,
  ProgressRootAsHookContract
> = asProgressRootProto as unknown as AsHookCaller<
  ProgressRootProps,
  ProgressRootExposes,
  ProgressRootAsHookContract
>;
export const progressRoot: Prototype<ProgressRootProps, ProgressRootExposes> =
  progressRootProto as Prototype<ProgressRootProps, ProgressRootExposes>;

export const asProgressLabel: AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
> = asProgressLabelProto as unknown as AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
>;
export const progressLabel: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;

export const asProgressTrack: AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
> = asProgressTrackProto as unknown as AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
>;
export const progressTrack: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressTrackProto as Prototype<ProgressPartProps, ProgressPartExposes>;

export const asProgressIndicator: AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
> = asProgressIndicatorProto as unknown as AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
>;
export const progressIndicator: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressIndicatorProto as Prototype<ProgressPartProps, ProgressPartExposes>;

export const asProgressValue: AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
> = asProgressValueProto as unknown as AsHookCaller<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
>;
export const progressValue: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;
