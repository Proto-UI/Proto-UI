import type { SvgRenderResult, SvgRendererHandle } from './contracts';
import { isLucideIconName, LUCIDE_ICON_REGISTRY, type LucideIconName } from './icons';
import { renderLucideShape, type RenderLucideShapeOptions } from './render';

export interface RenderLucideIconOptions extends RenderLucideShapeOptions {
  name: LucideIconName;
}

export function renderLucideIcon(
  renderer: SvgRendererHandle,
  options: RenderLucideIconOptions
): SvgRenderResult {
  const shapeFactory = isLucideIconName(options.name)
    ? LUCIDE_ICON_REGISTRY[options.name]
    : LUCIDE_ICON_REGISTRY.circle;
  return renderLucideShape(renderer, shapeFactory, options);
}
