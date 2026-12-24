import type { ProgressPartProps, ProgressRootProps } from '@proto.ui/prototypes-base/progress';
import {
  LIQUID_GLASS_PROGRESS_CONTEXT,
  LIQUID_GLASS_PROGRESS_PROMINENCES,
  type LiquidGlassProgressContext,
  type LiquidGlassProgressProminence,
} from './context';

export {
  LIQUID_GLASS_PROGRESS_CONTEXT,
  LIQUID_GLASS_PROGRESS_PROMINENCES,
  type LiquidGlassProgressContext,
  type LiquidGlassProgressProminence,
};

export type LiquidGlassProgressProminenceChoice = LiquidGlassProgressProminence | 'inherit';
export type LiquidGlassProgressDirection = 'ltr' | 'rtl';

export type LiquidGlassProgressRootProps = ProgressRootProps & {
  prominence?: LiquidGlassProgressProminence;
  dir?: LiquidGlassProgressDirection;
};

export type LiquidGlassProgressPartProps = ProgressPartProps & {
  prominence?: LiquidGlassProgressProminenceChoice;
  material?: 'auto' | 'opaque';
};

export function normalizeLiquidGlassProgressProminence(
  value: unknown
): LiquidGlassProgressProminence | null {
  if (value === undefined || value === null || value === 'inherit') return null;
  if (LIQUID_GLASS_PROGRESS_PROMINENCES.includes(value as LiquidGlassProgressProminence)) {
    return value as LiquidGlassProgressProminence;
  }
  return null;
}
