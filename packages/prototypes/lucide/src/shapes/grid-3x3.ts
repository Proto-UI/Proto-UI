// AUTO-GENERATED FILE. DO NOT EDIT.
// Source: lucide-static@1.8.0 icon-nodes.json (license ISC) + icons.config.json
// Command: pnpm --filter @proto.ui/prototypes-lucide run generate:icons

import type { LucideShapeFactory } from '../icon/contracts';

export const LUCIDE_ICON_NAME = 'grid-3x3' as const;
export const LUCIDE_GRID_3X3_SHAPE_FACTORY: LucideShapeFactory = (svg) => [
  svg.rect({ width: 18, height: 18, x: 3, y: 3, rx: 2 }),
  svg.path({ d: 'M3 9h18' }),
  svg.path({ d: 'M3 15h18' }),
  svg.path({ d: 'M9 3v18' }),
  svg.path({ d: 'M15 3v18' }),
];

export default LUCIDE_GRID_3X3_SHAPE_FACTORY;
