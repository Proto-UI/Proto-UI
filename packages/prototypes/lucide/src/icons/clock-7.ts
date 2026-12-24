// AUTO-GENERATED FILE. DO NOT EDIT.
// Source: lucide-static@1.8.0 icon-nodes.json (license ISC) + icons.config.json
// Command: pnpm --filter @proto.ui/prototypes-lucide run generate:icons

import { createLucideFixedIcon } from '../icon/fixed';
import type { LucideShapeFactory, SvgRendererHandle } from '../icon/contracts';
import { renderLucideShape, type RenderLucideShapeOptions } from '../icon/render';

export const LUCIDE_ICON_NAME = 'clock-7' as const;
export const LUCIDE_CLOCK_7_SHAPE_FACTORY: LucideShapeFactory = (svg) => [
  svg.circle({ cx: 12, cy: 12, r: 10 }),
  svg.path({ d: 'M12 6v6l-2 4' }),
];

export function renderLucideClock7Icon(
  renderer: SvgRendererHandle,
  options: RenderLucideShapeOptions = {}
) {
  return renderLucideShape(renderer, LUCIDE_CLOCK_7_SHAPE_FACTORY, options);
}

const fixed = createLucideFixedIcon({
  asHookName: 'as-lucide-clock-7-icon',
  prototypeName: 'lucide-clock-7-icon',
  shapeFactory: LUCIDE_CLOCK_7_SHAPE_FACTORY,
});

export const asLucideClock7Icon = fixed.asHook;
export const lucideClock7Icon = fixed.prototype;
export default lucideClock7Icon;
