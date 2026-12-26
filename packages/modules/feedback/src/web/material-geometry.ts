import type { MaterialPolicyInput } from '../material/shared-policy';

// Percentages use width for the horizontal radius and height for the vertical
// radius, even when a longhand has only one term.
const radiusLength = /^(\+?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(px|%)?$/i;

function radiusTerm(term: string, extent: number, scale: number): number {
  const match = radiusLength.exec(term);
  if (!match) return NaN;
  const n = Number(match[1]);
  if (match[2] === '%') return (n / 100) * extent;
  return match[2] || n === 0 ? n * scale : NaN;
}

/** The provider can clip only a rounded rectangle with one circular radius. */
function usedRadius(
  css: CSSStyleDeclaration,
  width: number,
  height: number,
  scaleX: number,
  scaleY: number
): number {
  const corners = [
    css.borderTopLeftRadius,
    css.borderTopRightRadius,
    css.borderBottomRightRadius,
    css.borderBottomLeftRadius,
  ];
  let radius: number | undefined;
  for (const corner of corners) {
    if (!corner) return NaN;
    if (radius !== undefined && corner === corners[0]) continue;
    const [x, y = x, extra] = corner.trim().split(/\s+/);
    if (!x || !y || extra !== undefined) return NaN;
    const rx = radiusTerm(x, width, scaleX);
    const ry = radiusTerm(y, height, scaleY);
    if (!Number.isFinite(rx) || !Number.isFinite(ry)) return NaN;
    radius ??= rx;
    const tolerance = 4 * Number.EPSILON * Math.max(radius, rx, ry);
    if (Math.abs(rx - radius) > tolerance || Math.abs(ry - radius) > tolerance) return NaN;
  }
  // CSS scales every corner by one overlap factor. It cannot make unequal radii
  // equal. For four equal circles the shorter side alone sets the limit.
  return Math.min(radius!, width / 2, height / 2);
}

function applyScale(css: CSSStyleDeclaration, scale: { x: number; y: number }): boolean {
  if (css.rotate && css.rotate !== 'none' && css.rotate !== '0deg') return false;
  if (css.perspective && css.perspective !== 'none') return false;
  if (css.transform && css.transform !== 'none') {
    const matrix = /^matrix(3d)?\(([^)]+)\)$/.exec(css.transform.trim());
    const n = matrix?.[2]?.split(',').map((value) => (value.trim() ? Number(value) : NaN));
    if (!n || !n.every(Number.isFinite)) return false;
    if (matrix?.[1]) {
      if (
        n.length !== 16 ||
        [1, 2, 3, 4, 6, 7, 8, 9, 11].some((i) => n[i] !== 0) ||
        n[10] === 0 ||
        n[15] !== 1
      )
        return false;
      scale.y *= n[5]!;
    } else {
      if (n.length !== 6 || n[1] !== 0 || n[2] !== 0) return false;
      scale.y *= n[3]!;
    }
    scale.x *= n[0]!;
  }
  if (css.scale && css.scale !== 'none') {
    const [x, y = x, z = '1', extra] = css.scale.trim().split(/\s+/);
    if (extra !== undefined || Number(z) !== 1) return false;
    scale.x *= Number(x);
    scale.y *= Number(y);
  }
  const zoom = css.getPropertyValue('zoom');
  if (zoom && zoom !== 'normal' && zoom !== '1') {
    const factor = zoom.endsWith('%') ? Number(zoom.slice(0, -1)) / 100 : Number(zoom);
    if (!(factor > 0)) return false;
    scale.x *= factor;
    scale.y *= factor;
  }
  return Number.isFinite(scale.x) && Number.isFinite(scale.y) && scale.x !== 0 && scale.y !== 0;
}

function composedParent(element: Element): Element | null {
  if (element.assignedSlot) return element.assignedSlot;
  if (element.parentElement) return element.parentElement;
  const parent = element.parentNode;
  return parent?.nodeType === 11 ? (parent as ShadowRoot).host : null;
}

/** The frame's bounds already include ancestor transforms, including those
 * above a shadow host. Convert pixel lengths into that same coordinate space. */
export function materialGeometry(
  root: HTMLElement,
  css: CSSStyleDeclaration | null,
  bounds: DOMRect,
  measurable: boolean,
  dpr: number
): MaterialPolicyInput['geometry'] {
  const width = measurable ? bounds.width : 0;
  const height = measurable ? bounds.height : 0;
  const scale = { x: 1, y: 1 };
  const view = root.ownerDocument.defaultView;
  let axisAligned = !!css && measurable && applyScale(css, scale);
  for (let node = composedParent(root); node && axisAligned; node = composedParent(node)) {
    axisAligned = !!view && applyScale(view.getComputedStyle(node), scale);
  }
  const radius =
    css && axisAligned ? usedRadius(css, width, height, Math.abs(scale.x), Math.abs(scale.y)) : NaN;
  return { width, height, radius, dpr, axisAligned };
}
