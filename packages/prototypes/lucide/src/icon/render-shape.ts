import type {
  LucideShapeFactory,
  LucideVisualProps,
  SvgRenderResult,
  SvgRendererHandle,
} from './contracts';

export interface RenderLucideShapeOptions extends LucideVisualProps {}

export interface ResolvedLucideShapeOptions {
  readonly size: number;
  readonly strokeWidth: number;
  readonly stroke: string;
  readonly fill: string;
}

function normalizePositiveNumber(value: number, fallback: number): number {
  return value > 0 && value < Infinity ? value : fallback;
}

export function renderResolvedLucideShape(
  renderer: SvgRendererHandle,
  shapeFactory: LucideShapeFactory,
  options: ResolvedLucideShapeOptions
): SvgRenderResult {
  // P-LUCIDE-ICON-SVG-PROJECTION, P-LUCIDE-ICON-VISUAL-NORMALIZATION
  const size = normalizePositiveNumber(options.size, 24);
  const strokeWidth = normalizePositiveNumber(options.strokeWidth, 2);

  return renderer.svg.root(
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: options.fill,
      stroke: options.stroke,
      strokeWidth,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    shapeFactory(renderer.svg)
  );
}

export function renderLucideShape(
  renderer: SvgRendererHandle,
  shapeFactory: LucideShapeFactory,
  options: RenderLucideShapeOptions = {}
): SvgRenderResult {
  const { size = 24, strokeWidth = 2, stroke = 'currentColor', fill = 'none' } = options;
  return renderResolvedLucideShape(renderer, shapeFactory, {
    size,
    strokeWidth,
    stroke,
    fill,
  });
}
