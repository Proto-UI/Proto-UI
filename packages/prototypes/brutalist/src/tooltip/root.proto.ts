import { definePrototype } from '@proto.ui/core';
import { asTooltipRoot } from '@proto.ui/prototypes-base/tooltip';
import type { BrutalistTooltipRootExposes, BrutalistTooltipRootProps } from './types';
export const BrutalistTooltipRoot = definePrototype<
  BrutalistTooltipRootProps,
  BrutalistTooltipRootExposes
>({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'brutalist-tooltip-root',
  setup() {
    asTooltipRoot();
  },
});
