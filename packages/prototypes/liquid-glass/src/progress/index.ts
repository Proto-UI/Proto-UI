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
import type { LiquidGlassProgressPartProps, LiquidGlassProgressRootProps } from './shared';

const progressRoot: Prototype<LiquidGlassProgressRootProps, ProgressRootExposes> =
  progressRootProto as Prototype<LiquidGlassProgressRootProps, ProgressRootExposes>;
const progressLabel: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;
const progressTrack: Prototype<LiquidGlassProgressPartProps, ProgressPartExposes> =
  progressTrackProto as Prototype<LiquidGlassProgressPartProps, ProgressPartExposes>;
const progressIndicator: Prototype<LiquidGlassProgressPartProps, ProgressPartExposes> =
  progressIndicatorProto as Prototype<LiquidGlassProgressPartProps, ProgressPartExposes>;
const progressValue: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;

export { progressRoot, progressLabel, progressTrack, progressIndicator, progressValue };
export { LIQUID_GLASS_PROGRESS_PROMINENCES } from './shared';
export type {
  LiquidGlassProgressProminence,
  LiquidGlassProgressProminenceChoice,
  LiquidGlassProgressDirection,
  LiquidGlassProgressRootProps,
  LiquidGlassProgressPartProps,
} from './shared';
export type * from '@proto.ui/prototypes-base/progress';
