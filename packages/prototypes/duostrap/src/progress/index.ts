import type { Prototype } from '@proto.ui/core';
import type { ProgressPartExposes, ProgressPartProps } from '@proto.ui/prototypes-base/progress';
import progressRoot from './root.proto';
import progressLabelProto from './label.proto';
import progressTrackProto from './track.proto';
import progressIndicator from './indicator.proto';
import progressValueProto from './value.proto';

const progressLabel = progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressTrack = progressTrackProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressValue = progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;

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
