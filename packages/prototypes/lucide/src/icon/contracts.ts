import type { SvgFactories, SvgNode } from '@proto.ui/core/authoring';

export type LucideShapeFactory = (svg: SvgFactories) => SvgNode | readonly SvgNode[];

export interface LucideVisualProps {
  size?: number;
  strokeWidth?: number;
  stroke?: string;
  fill?: string;
}

export type SvgRendererHandle = { svg: SvgFactories };
export type SvgRenderResult = SvgNode;
