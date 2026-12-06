import { createContextKey } from '@proto.ui/core';
import type { DuostrapToggleGroupSize, DuostrapToggleGroupVariant } from './types';

export type DuostrapToggleGroupVisualContext = {
  orientation: string;
  variant: DuostrapToggleGroupVariant;
  size: DuostrapToggleGroupSize;
};

/** Presentation-only transport of the effective axis and Bootstrap btn-group options. */
export const TOGGLE_GROUP_VISUAL_AXIS = createContextKey<DuostrapToggleGroupVisualContext>(
  'duostrap-toggle-group-visual-axis'
);
