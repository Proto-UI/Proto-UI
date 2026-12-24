import type { Prototype } from '@proto.ui/core';
import type {
  ProgressPartExposes,
  ProgressPartProps,
  ProgressRootExposes,
} from '@proto.ui/prototypes-base/progress';
import progressRootProto from './root.proto';
import progressLabelProto from './label.proto';
import progressTrackProto from './track.proto';
import progressValueProto from './value.proto';
import type { LiquidGlassProgressPartProps, LiquidGlassProgressRootProps } from './shared';

export const progressRoot: Prototype<LiquidGlassProgressRootProps, ProgressRootExposes> =
  progressRootProto as Prototype<LiquidGlassProgressRootProps, ProgressRootExposes>;
export const progressLabel: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;
export const progressTrack: Prototype<LiquidGlassProgressPartProps, ProgressPartExposes> =
  progressTrackProto as Prototype<LiquidGlassProgressPartProps, ProgressPartExposes>;
export const progressValue: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;
export { default as progressIndicator } from './indicator.proto';
export { LIQUID_GLASS_PROGRESS_PROMINENCES } from './shared';
export type {
  LiquidGlassProgressProminence,
  LiquidGlassProgressProminenceChoice,
  LiquidGlassProgressDirection,
  LiquidGlassProgressRootProps,
  LiquidGlassProgressPartProps,
} from './shared';
export type * from '@proto.ui/prototypes-base/progress';
