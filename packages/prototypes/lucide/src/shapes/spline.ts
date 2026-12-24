// AUTO-GENERATED FILE. DO NOT EDIT.
// Source: lucide-static@1.8.0 icon-nodes.json (license ISC) + icons.config.json
// Command: pnpm --filter @proto.ui/prototypes-lucide run generate:icons

import type { LucideShapeFactory } from '../icon/contracts';

export const LUCIDE_ICON_NAME = 'spline' as const;
export const LUCIDE_SPLINE_SHAPE_FACTORY: LucideShapeFactory = (svg) => [
  svg.circle({ cx: 19, cy: 5, r: 2 }),
  svg.circle({ cx: 5, cy: 19, r: 2 }),
  svg.path({ d: 'M5 17A12 12 0 0 1 17 5' }),
];

export default LUCIDE_SPLINE_SHAPE_FACTORY;
