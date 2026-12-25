import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import type {
  LiquidGlassToggleGroupMaterial,
  LiquidGlassToggleGroupSize,
  LiquidGlassToggleGroupVariant,
} from './types';

export type LiquidGlassToggleGroupVisualContext = {
  orientation: string;
  variant: LiquidGlassToggleGroupVariant;
  size: LiquidGlassToggleGroupSize;
  material: LiquidGlassToggleGroupMaterial;
  /** Exactly one item is selected. */
  single: boolean;
};

/** Presentation facts that Root shares with its items and the indicator. */
export const TOGGLE_GROUP_VISUAL_CONTEXT = createContextKey<LiquidGlassToggleGroupVisualContext>(
  'liquid-glass-toggle-group-visual-context'
);

/** The selected item tells the mark under it that a hand is there. */
export const SEGMENTS_FAMILY = createAnatomyFamily('liquid-glass-segments', {
  roles: { root: {}, item: {}, indicator: { actions: { hold: [] } } },
  cardinality: {
    root: { min: 1, max: 1 },
    item: { min: 0, max: '*' },
    indicator: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'item' },
    { kind: 'contains', parent: 'root', child: 'indicator' },
  ],
});
