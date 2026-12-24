/**
 * Flutter host for a planned SVG drawing: a private `CustomPainter` whose fields are exactly the
 * values that may change, and the `CustomPaint` that lays it out. Geometry prints as native
 * `Canvas` and `Path` calls; the shared plan has already parsed it.
 */

import type { Class, Expr } from '../emit/dart-ast.ts';
import type { SvgDrawing } from '../svg-drawing.ts';
import {
  buildSvgLayoutWidget,
  buildSvgPainterClass,
  createSvgPainterState,
  type FlutterSvgHost,
} from './flutter/svg-painter.ts';

/** Flutter names a painter spells; a component of the same name needs the import prefix. */
export const FLUTTER_SVG_NAMES = [
  'AspectRatio',
  'Builder',
  'Canvas',
  'Center',
  'Color',
  'CustomPaint',
  'CustomPainter',
  'ExcludeSemantics',
  'LimitedBox',
  'Offset',
  'Paint',
  'PaintingStyle',
  'Path',
  'PathFillType',
  'RRect',
  'Radius',
  'Rect',
  'Size',
  'StrokeCap',
  'StrokeJoin',
];

/** The painter class called `painter`, and the widget that shows it. */
export function lowerFlutterSvg(
  drawing: SvgDrawing,
  painter: string,
  host: FlutterSvgHost,
  /** Whether an element of this component may style the drawing, so the ambient color is only
   * known below that element and not at the State's own context. */
  styled: boolean
): { painter: Class; widget: Expr } {
  const state = createSvgPainterState(host, styled);
  const painterClass = buildSvgPainterClass(state, painter, drawing);
  const widget = buildSvgLayoutWidget(state, drawing, painter);
  return { painter: painterClass, widget };
}
