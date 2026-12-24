// AUTO-GENERATED FILE. DO NOT EDIT.
// Source: lucide-static@1.8.0 icon-nodes.json (license ISC) + icons.config.json
// Command: pnpm --filter @proto.ui/prototypes-lucide run generate:icons

import type { LucideShapeFactory } from '../icon/contracts';

export const LUCIDE_ICON_NAME = 'currency' as const;
export const LUCIDE_CURRENCY_SHAPE_FACTORY: LucideShapeFactory = (svg) => [
  svg.circle({ cx: 12, cy: 12, r: 8 }),
  svg.line({ x1: 3, x2: 6, y1: 3, y2: 6 }),
  svg.line({ x1: 21, x2: 18, y1: 3, y2: 6 }),
  svg.line({ x1: 3, x2: 6, y1: 21, y2: 18 }),
  svg.line({ x1: 21, x2: 18, y1: 21, y2: 18 }),
];

export default LUCIDE_CURRENCY_SHAPE_FACTORY;
