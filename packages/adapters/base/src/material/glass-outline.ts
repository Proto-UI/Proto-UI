import { arrowCurve, arrowOutline, type SurfaceArrow } from '@proto.ui/module-positioning/web';
import { LIQUID_GLASS_OPTICS as K } from './liquid-glass-optics.generated';

/** A box with round corners, or such a body and its arrow. Then the size holds both. */
export type GlassShape = Readonly<{
  width: number;
  height: number;
  radius: number;
  continuous?: boolean;
  arrow?: SurfaceArrow;
}>;

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** The shape without its arrow, from its left upper corner. */
export function glassBody({
  width,
  height,
  arrow,
}: Pick<GlassShape, 'width' | 'height' | 'arrow'>) {
  const room = (edge: SurfaceArrow['edge']) => (arrow?.edge === edge ? arrow.height : 0);
  const [left, top] = [room('left'), room('top')];
  return { left, top, width: width - left - room('right'), height: height - top - room('bottom') };
}

/** How far the outline of the system lies below that of a circular corner, `end` from the corner. */
function sink(size: number, end: number, { radius, continuous }: GlassShape) {
  if (!continuous || !(radius > 0)) return 0;
  const room = clamp((size / (2 * radius) - 1) / (K.cornerSinkAt + K.cornerSinkWidth - 1));
  const delta = (end / radius - K.cornerSinkAt) / K.cornerSinkWidth;
  return K.cornerSink * radius * room * Math.max(1 - delta * delta, 0) ** 2;
}

/**
 * Depth below the edge, the direction inward and the one that decides about the light at the edge, at
 * a point from the middle of the shape: `edge`,
 * `lensEdge` and `arrowEdge` of the glass program.
 */
export function glassEdge(x: number, y: number, shape: GlassShape) {
  const { radius, arrow } = shape;
  const { left, top, width, height } = glassBody(shape);
  x += shape.width / 2 - left - width / 2;
  y += shape.height / 2 - top - height / 2;
  const [cornerX, cornerY] = [
    Math.abs(x) - (width / 2 - radius),
    Math.abs(y) - (height / 2 - radius),
  ];
  const [towardX, towardY] = [x < 0 ? 1 : -1, y < 0 ? 1 : -1];
  let depth: number, inX: number, inY: number;
  if (cornerX > 0 && cornerY > 0) {
    const length = Math.hypot(cornerX, cornerY);
    depth = radius - length;
    [inX, inY] = [(towardX * cornerX) / length, (towardY * cornerY) / length];
  } else {
    depth = radius - Math.max(cornerX, cornerY);
    [inX, inY] = cornerX > cornerY ? [towardX, 0] : [0, towardY];
  }
  const sinkX = sink(width, width / 2 - Math.abs(x), shape);
  const sinkY = sink(height, height / 2 - Math.abs(y), shape);
  depth -= sinkX * Math.abs(inY) + sinkY * Math.abs(inX);
  if (!arrow) return { depth, inX, inY, litX: inX, litY: inY };

  const upright = arrow.edge === 'top' || arrow.edge === 'bottom';
  const sign = arrow.edge === 'top' || arrow.edge === 'left' ? -1 : 1;
  const along = (upright ? x + width / 2 : y + height / 2) - arrow.at;
  const out = sign * (upright ? y : x) - (upright ? height : width) / 2;
  const { round, toe, tip, sin, cos, foot } = arrowCurve(arrow);
  const away = Math.abs(along);
  // Beside the arrow, or nearer to another edge than to the one that it stands on.
  if (away >= foot || depth < -out - 1) return { depth, inX, inY, litX: inX, litY: inY };
  let inAlong: number, inOut: number;
  const [toFoot, overFoot] = [foot - away, out - toe];
  if (toFoot * cos + overFoot * sin <= 0) {
    const length = Math.max(Math.hypot(toFoot, overFoot), 1e-6);
    depth = length - toe;
    [inAlong, inOut] = [-toFoot / length, overFoot / length];
  } else if ((out - tip) * sin > away * cos) {
    const length = Math.max(Math.hypot(away, out - tip), 1e-6);
    depth = round - length;
    [inAlong, inOut] = [-away / length, (tip - out) / length];
  } else {
    depth = round + tip * cos - away * sin - out * cos;
    [inAlong, inOut] = [-sin, -cos];
  }
  // Both sides are as near in the middle, where the direction must not jump from one to the other.
  inAlong *= Math.sign(along) * Math.min(1, away / Math.max(depth, 1e-3));
  depth -= (upright ? sinkX : sinkY) * Math.abs(inOut);
  inOut *= sign;
  // Both sides of the arrow have as much light as the edge that it stands on.
  const [litX, litY] = upright ? [0, -sign] : [-sign, 0];
  return upright
    ? { depth, inX: inAlong, inY: inOut, litX, litY }
    : { depth, inX: inOut, inY: inAlong, litX, litY };
}

/** The outline as a path from the left upper corner of the shape, `grow` px outside of it. */
export function glassOutline(
  shape: GlassShape,
  grow: number,
  draw: Pick<Path2D, 'moveTo' | 'lineTo' | 'closePath'>
): void {
  const { radius, arrow } = shape;
  const body = glassBody(shape);
  const points: [number, number][] = [];
  // The four edges in turn, each from the middle of a corner to that of the next one.
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
    const upright = edge === 'top' || edge === 'bottom';
    const back = edge === 'bottom' || edge === 'left';
    const [size, across] = upright ? [body.width, body.height] : [body.height, body.width];
    // `along` runs from the left or upper end of the edge and `out` away from the body.
    const put = (along: number, out: number) => {
      const place = edge === 'top' || edge === 'left' ? -out : across + out;
      points.push([body.left + (upright ? along : place), body.top + (upright ? place : along)]);
    };
    const half: [number, number][] = [];
    for (let i = 0; i <= 12; i++) {
      const angle = (Math.PI / 4) * (1 - i / 12);
      const place = radius * (1 - Math.sin(angle));
      const reach = grow - sink(size, place, shape) * Math.cos(angle);
      half.push([
        place - reach * Math.sin(angle),
        radius * (Math.cos(angle) - 1) + reach * Math.cos(angle),
      ]);
    }
    const sunken = shape.continuous
      ? Math.min(size / 2, radius * (K.cornerSinkAt + K.cornerSinkWidth))
      : 0;
    for (let place = radius + 1; place < sunken; place++)
      half.push([place, grow - sink(size, place, shape)]);
    const line = [...half];
    if (arrow?.edge === edge) {
      const lower = sink(size, Math.min(arrow.at, size - arrow.at), shape);
      const side = arrowOutline(arrowCurve(arrow), -grow);
      line.push(...side.map(([u, v]) => [arrow.at - u, v - lower] as [number, number]));
      line.push(...side.map(([u, v]) => [arrow.at + u, v - lower] as [number, number]).reverse());
    }
    line.push(...half.map(([along, out]) => [size - along, out] as [number, number]).reverse());
    for (const [along, out] of back ? line.reverse() : line) put(along, out);
  }
  points.forEach(([x, y], i) => (i ? draw.lineTo(x, y) : draw.moveTo(x, y)));
  draw.closePath();
}
