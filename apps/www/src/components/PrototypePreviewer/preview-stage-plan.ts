import type { DemoProgressStage } from './demo-types';

/**
 * A stage appears in the plan only when this composition really performs it.
 * Adapter ownership and compiler artifacts are both explicit: a composition
 * that declares neither never reports a stage it does not run.
 */
export function planPreviewStages(options: {
  /** This composition owns at least one Adapter-built host. */
  adapter: boolean;
  /** This composition binds at least one compiler artifact. */
  compiled: boolean;
}): readonly DemoProgressStage[] {
  if (options.adapter) return ['load', 'adapt', 'render'];
  if (options.compiled) return ['load', 'compile', 'render'];
  return ['load', 'render'];
}
