// AUTO-GENERATED FILE. DO NOT EDIT.
// Source: lucide-static@1.8.0 icon-nodes.json (license ISC) + icons.config.json
// Command: pnpm --filter @proto.ui/prototypes-lucide run generate:icons

import { createLucideFixedIcon } from '../icon/fixed';
import type { LucideShapeFactory, SvgRendererHandle } from '../icon/contracts';
import { renderLucideShape, type RenderLucideShapeOptions } from '../icon/render';

export const LUCIDE_ICON_NAME = 'group' as const;
export const LUCIDE_GROUP_SHAPE_FACTORY: LucideShapeFactory = (svg) => [
  svg.path({ d: 'M3 7V5c0-1.1.9-2 2-2h2' }),
  svg.path({ d: 'M17 3h2c1.1 0 2 .9 2 2v2' }),
  svg.path({ d: 'M21 17v2c0 1.1-.9 2-2 2h-2' }),
  svg.path({ d: 'M7 21H5c-1.1 0-2-.9-2-2v-2' }),
  svg.rect({ width: 7, height: 5, x: 7, y: 7, rx: 1 }),
  svg.rect({ width: 7, height: 5, x: 10, y: 12, rx: 1 }),
];

export function renderLucideGroupIcon(
  renderer: SvgRendererHandle,
  options: RenderLucideShapeOptions = {}
) {
  return renderLucideShape(renderer, LUCIDE_GROUP_SHAPE_FACTORY, options);
}

const fixed = createLucideFixedIcon({
  asHookName: 'as-lucide-group-icon',
  prototypeName: 'lucide-group-icon',
  shapeFactory: LUCIDE_GROUP_SHAPE_FACTORY,
});

export const asLucideGroupIcon = fixed.asHook;
export const lucideGroupIcon = fixed.prototype;
export default lucideGroupIcon;
