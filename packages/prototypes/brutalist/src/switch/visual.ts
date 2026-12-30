import { createContextKey } from '@proto.ui/core/authoring';
import type { BrutalistSwitchSize } from './types';

export const BRUTALIST_SWITCH_VISUAL = createContextKey<{
  size: BrutalistSwitchSize;
}>('brutalist-switch-visual');
