// AUTO-GENERATED FILE. DO NOT EDIT.
// Source: lucide-static@1.8.0 icon-nodes.json (license ISC) + icons.config.json
// Command: pnpm --filter @proto.ui/prototypes-lucide run generate:icons

import { createLucideFixedIcon } from '../icon/fixed';
import type { LucideShapeFactory, SvgRendererHandle } from '../icon/contracts';
import { renderLucideShape, type RenderLucideShapeOptions } from '../icon/render';

export const LUCIDE_ICON_NAME = 'toggle-right' as const;
export const LUCIDE_TOGGLE_RIGHT_SHAPE_FACTORY: LucideShapeFactory = (svg) => [
  svg.circle({ cx: 15, cy: 12, r: 3 }),
  svg.rect({ width: 20, height: 14, x: 2, y: 5, rx: 7 }),
];

export function renderLucideToggleRightIcon(
  renderer: SvgRendererHandle,
  options: RenderLucideShapeOptions = {}
) {
  return renderLucideShape(renderer, LUCIDE_TOGGLE_RIGHT_SHAPE_FACTORY, options);
}

const fixed = createLucideFixedIcon({
  asHookName: 'as-lucide-toggle-right-icon',
  prototypeName: 'lucide-toggle-right-icon',
  shapeFactory: LUCIDE_TOGGLE_RIGHT_SHAPE_FACTORY,
});

export const asLucideToggleRightIcon = fixed.asHook;
export const lucideToggleRightIcon = fixed.prototype;
export default lucideToggleRightIcon;
