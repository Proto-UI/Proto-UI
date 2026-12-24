import type { Prototype } from '@proto.ui/core';
import type {
  ProgressPartExposes,
  ProgressPartProps,
  ProgressRootExposes,
} from '@proto.ui/prototypes-base/progress';
import progressRootProto from './root.proto';
import progressLabelProto from './label.proto';
import progressTrackProto from './track.proto';
import progressIndicatorProto from './indicator.proto';
import progressValueProto from './value.proto';
import type { BrutalistProgressRootProps } from './types';

const progressRoot: Prototype<BrutalistProgressRootProps, ProgressRootExposes> =
  progressRootProto as Prototype<BrutalistProgressRootProps, ProgressRootExposes>;
const progressLabel: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressTrack: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressTrackProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressIndicator: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressIndicatorProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressValue: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;

export { progressRoot, progressLabel, progressTrack, progressIndicator, progressValue };
export type { BrutalistProgressDirection, BrutalistProgressRootProps } from './types';
export type * from '@proto.ui/prototypes-base/progress';
