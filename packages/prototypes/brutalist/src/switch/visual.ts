import { asSwitchThumb } from '@proto.ui/prototypes-base/switch';
import type { BrutalistSwitchThumbProps, BrutalistSwitchThumbExposes, BrutalistSwitchThumbAsHookContract } from './types';
export type { AnatomyPartView, RunHandle } from '@proto.ui/core';
import { createContextKey, defineHook } from '@proto.ui/core';
import type { BrutalistSwitchSize } from './types';

export const BRUTALIST_SWITCH_VISUAL = createContextKey<{
  size: BrutalistSwitchSize;
}>('brutalist-switch-visual');

export function normalizeBrutalistSwitchSize(value: unknown): BrutalistSwitchSize {
  return value === 'sm' ? 'sm' : 'default';
}

export const useThumbFacts = defineHook<BrutalistSwitchThumbProps, BrutalistSwitchThumbExposes, BrutalistSwitchThumbAsHookContract>({
  name: 'brutalist-switch-thumb-facts',
  setup() { asSwitchThumb(); },
});
