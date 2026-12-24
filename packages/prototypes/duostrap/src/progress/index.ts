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
import type { DuostrapProgressPartProps, DuostrapProgressRootProps } from './shared';

const progressRoot: Prototype<DuostrapProgressRootProps, ProgressRootExposes> =
  progressRootProto as Prototype<DuostrapProgressRootProps, ProgressRootExposes>;
const progressLabel: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressTrack: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressTrackProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressIndicator: Prototype<DuostrapProgressPartProps, ProgressPartExposes> =
  progressIndicatorProto as unknown as Prototype<
    DuostrapProgressPartProps,
    ProgressPartExposes
  >;
const progressValue: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;

export { progressRoot, progressLabel, progressTrack, progressIndicator, progressValue };
export { DUOSTRAP_PROGRESS_VARIANTS } from './shared';
export type {
  DuostrapProgressVariant,
  DuostrapProgressVariantChoice,
  DuostrapProgressDirection,
  DuostrapProgressRootProps,
  DuostrapProgressPartProps,
} from './shared';
export type * from '@proto.ui/prototypes-base/progress';
