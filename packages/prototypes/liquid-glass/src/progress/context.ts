import { createContextKey } from '@proto.ui/core/authoring';

export const LIQUID_GLASS_PROGRESS_PROMINENCES = ['regular', 'prominent', 'destructive'] as const;

export type LiquidGlassProgressProminence = (typeof LIQUID_GLASS_PROGRESS_PROMINENCES)[number];

export type LiquidGlassProgressContext = {
  prominence: LiquidGlassProgressProminence;
};

export const LIQUID_GLASS_PROGRESS_CONTEXT =
  createContextKey<LiquidGlassProgressContext>('liquid-glass-progress');
