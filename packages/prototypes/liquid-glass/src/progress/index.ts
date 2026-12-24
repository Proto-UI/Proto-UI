import type { Prototype } from '@proto.ui/core';
import type { ProgressPartExposes, ProgressPartProps } from '@proto.ui/prototypes-base/progress';
import progressLabelProto from './label.proto';
import progressValueProto from './value.proto';

export { default as progressRoot } from './root.proto';
export const progressLabel: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressLabelProto as Prototype<ProgressPartProps, ProgressPartExposes>;
export const progressValue: Prototype<ProgressPartProps, ProgressPartExposes> =
  progressValueProto as Prototype<ProgressPartProps, ProgressPartExposes>;
export { default as progressTrack } from './track.proto';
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
