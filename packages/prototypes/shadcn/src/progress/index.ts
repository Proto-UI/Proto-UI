import type { Prototype } from '@proto.ui/core';
import type { ProgressPartExposes, ProgressRootExposes } from '@proto.ui/prototypes-base/progress';
import progressRootProto from './root.proto';
import progressLabelProto from './label.proto';
import progressTrackProto from './track.proto';
import progressIndicatorProto from './indicator.proto';
import progressValueProto from './value.proto';
import type { ShadcnProgressPartProps, ShadcnProgressRootProps } from './types';

const progressRoot: Prototype<ShadcnProgressRootProps, ProgressRootExposes> =
  progressRootProto as Prototype<ShadcnProgressRootProps, ProgressRootExposes>;
const progressLabel: Prototype<ShadcnProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ShadcnProgressPartProps, ProgressPartExposes>;
const progressTrack: Prototype<ShadcnProgressPartProps, ProgressPartExposes> =
  progressTrackProto as Prototype<ShadcnProgressPartProps, ProgressPartExposes>;
const progressValue: Prototype<ShadcnProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ShadcnProgressPartProps, ProgressPartExposes>;

const progressIndicator: Prototype<ShadcnProgressPartProps, ProgressPartExposes> =
  progressIndicatorProto as unknown as Prototype<ShadcnProgressPartProps, ProgressPartExposes>;

export { progressRoot, progressLabel, progressTrack, progressIndicator, progressValue };
export type {
  ShadcnProgressDirection,
  ShadcnProgressRootProps,
  ShadcnProgressPartProps,
} from './types';
export type * from '@proto.ui/prototypes-base/progress';
