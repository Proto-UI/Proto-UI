import { webMotionScales, webMotionBoxes } from '@proto.ui/module-base';
export type AxisGeometry = {
  origin: number;
  span: number;
  deltaSpan: number;
  sign: 1 | -1;
  /**
   * Untransformed layout extents used by 'cancel-on-extent-change' only.
   * Transformed rect extents wobble by a few hundredths of a CSS pixel while a
   * translated surface is repainted; they are measured positions, not the
   * accepted contact basis.
   */
  basisSpan?: number;
  /** What two readings of `basisSpan` may differ by without a change of layout. */
  basisError?: number;
  basisDeltaSpan?: number;
  /** 分别测量各面板边缘时，坐标舍入引入的总跨度误差上界。 */
  basisDeltaError?: number;
};
// 除了读数本身的误差，只允许求和时的双精度舍入差。
export const sameExtent = (a: number, b: number, measurementError = 0) =>
  Math.abs(a - b) <= measurementError + Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b)) * 16;

/** The one axis to measure and which way it counts. */
export type AxisGeometryConfig = {
  axis: 'horizontal' | 'vertical';
  direction?: string;
  reverse?: boolean;
  contactBasis?: string;
};

function axisAligned(target: HTMLElement): boolean {
  const win = target.ownerDocument.defaultView;
  if (!win) return false;
  for (let node: Element | null = target; node; ) {
    const style = win.getComputedStyle(node);
    // A rotated/skewed/perspective layout has no single viewport-axis interval.
    const transform = style.transform;
    if (transform && transform !== 'none') {
      const match = /^matrix\(([^)]+)\)$/.exec(transform);
      if (!match) return false;
      const values = match[1].split(',').map(Number);
      if (
        values.length !== 6 ||
        !values.every(Number.isFinite) ||
        values[0] <= 0 ||
        values[3] <= 0 ||
        values[1] !== 0 ||
        values[2] !== 0
      )
        return false;
    }
    const rotation = style.getPropertyValue('rotate');
    if (rotation && rotation !== 'none' && rotation !== '0deg') return false;
    const scaling = style.getPropertyValue('scale');
    if (scaling && scaling !== 'none') {
      const scales = scaling.trim().split(/\s+/).map(Number);
      if (scales.length > 2 || !scales.every((value) => Number.isFinite(value) && value > 0))
        return false;
    }
    if (style.perspective && style.perspective !== 'none') return false;
    const root = node.getRootNode();
    node = node.parentElement ?? ('host' in root ? (root as ShadowRoot).host : null);
  }
  return true;
}
/** The size that the root motion paints an element at, as a factor on one axis. */
function ownScale(element: Element, horizontal: boolean): number {
  const scale = webMotionBoxes.get(element)?.[horizontal ? 'across' : 'down'] ?? 1;
  return scale > 0 ? scale : 1;
}

export function axisGeometry(
  target: HTMLElement,
  config: AxisGeometryConfig,
  travel?: readonly HTMLElement[],
  deltaBasis?: readonly HTMLElement[]
): AxisGeometry | null {
  if (!target.isConnected) return null;
  const win = target.ownerDocument.defaultView;
  if (!win) return null;
  const rect = target.getBoundingClientRect();
  const horizontal = config.axis === 'horizontal';
  const computed = (element: HTMLElement) => win.getComputedStyle(element);
  const read = (value: string) => (value === '' ? 0 : Number.parseFloat(value));
  /** Fresh untransformed border-box measurement in CSS pixels. */
  const untransformedBox = (element: HTMLElement) => {
    const style = computed(element);
    const before =
      read(horizontal ? style.borderLeftWidth : style.borderTopWidth) +
      read(horizontal ? style.paddingLeft : style.paddingTop);
    const after =
      read(horizontal ? style.borderRightWidth : style.borderBottomWidth) +
      read(horizontal ? style.paddingRight : style.paddingBottom);
    const specified = Number.parseFloat(horizontal ? style.width : style.height);
    const extent = style.boxSizing === 'border-box' ? specified : specified + before + after;
    return { before, after, extent };
  };
  /**
   * Untransformed border-box extent in CSS pixels, the transform-independent
   * counterpart of the measured rect extent used only by the contact-basis
   * cancellation below.
   */
  const untransformedExtent = (element: HTMLElement): number => {
    const extent = untransformedBox(element).extent;
    return Number.isFinite(extent) ? extent : NaN;
  };
  let origin = horizontal ? rect.left : rect.top;
  let span = horizontal ? rect.width : rect.height;
  const rectSpan = span;
  if (!Number.isFinite(origin) || !Number.isFinite(span) || span <= 0) return null;
  let basisLess = 0;
  let basisWay: number | undefined;
  if (travel) {
    if (
      !travel.length ||
      !axisAligned(target) ||
      travel.some(
        (part) =>
          !part.isConnected || part.ownerDocument !== target.ownerDocument || !axisAligned(part)
      )
    )
      return null;
    // What the root motion paints is no layout: the interval is that of the region at rest.
    const own = ownScale(target, horizontal);
    const middle = origin + span / 2;
    const still = middle - (webMotionBoxes.get(target)?.[horizontal ? 'x' : 'y'] ?? 0);
    span /= own;
    origin = still - span / 2;
    // Computed CSS extents and border/padding are untransformed. Convert their
    // inset to the same viewport CSS-pixel space as the two measured boxes.
    const { before, after, extent: cssBorderBox } = untransformedBox(target);
    if (!Number.isFinite(cssBorderBox) || cssBorderBox <= 0) return null;
    const scale = span / cssBorderBox;
    const extents = travel.map(untransformedExtent);
    if (!extents.every((extent) => Number.isFinite(extent) && extent > 0)) return null;
    if (travel.length > 1) {
      let first = Infinity;
      let last = -Infinity;
      for (const part of travel) {
        const box = part.getBoundingClientRect();
        const at = horizontal ? box.left + box.width / 2 : box.top + box.height / 2;
        const place = still + (at - middle) / own;
        first = Math.min(first, place);
        last = Math.max(last, place);
      }
      origin = first;
      span = last - first;
      // The way in layout pixels, whatever paints the region at another size.
      basisWay = (span * own * cssBorderBox) / rectSpan;
    } else {
      const handleRect = travel[0]!.getBoundingClientRect();
      const handle =
        (horizontal ? handleRect.width : handleRect.height) /
        own /
        ownScale(travel[0]!, horizontal);
      if (
        ![before, after, scale, handle].every(Number.isFinite) ||
        before < 0 ||
        after < 0 ||
        scale <= 0 ||
        handle <= 0
      )
        return null;
      origin += before * scale + handle / 2;
      span -= (before + after) * scale + handle;
      basisLess = before + after + extents[0]!;
    }
    if (!Number.isFinite(origin) || !Number.isFinite(span) || span <= 0) return null;
  }
  let deltaSpan = span;
  // translate 按布局盒百分比计算，按压放大不改变该分母。
  const scale = webMotionScales.get(target);
  if (!travel && scale && computed(target).getPropertyValue('scale') === scale)
    deltaSpan /= Number(scale);
  let deltaError = 0;
  if (deltaBasis) {
    if (!deltaBasis.length || !axisAligned(target)) return null;
    deltaSpan = 0;
    for (const part of deltaBasis) {
      if (!part.isConnected || part.ownerDocument !== target.ownerDocument || !axisAligned(part))
        return null;
      const rect = part.getBoundingClientRect();
      const extent = horizontal ? rect.width : rect.height;
      if (!Number.isFinite(extent) || extent < 0) return null;
      deltaSpan += extent;
      // 缩放后 Blink 先把视口两端坐标分别舍入到 float32，再求宽高。
      // 每个端点最多损失半个 ULP。只对这种精度的读数累计误差，
      // 保留原始位移分母，避免把重分配时的舍入差当成外部尺寸变化。
      const start = horizontal ? rect.left : rect.top;
      const end = start + extent;
      if (Math.fround(start) === start && Math.fround(end) === end) {
        deltaError += (Math.abs(start) + Math.abs(end)) * 2 ** -24;
      }
    }
    if (!Number.isFinite(deltaSpan) || deltaSpan <= 0) return null;
  }
  const reverse = (horizontal && config.direction === 'rtl') !== !!config.reverse;
  if (config.contactBasis !== 'cancel-on-extent-change') {
    return { origin, span, deltaSpan, sign: reverse ? -1 : 1 };
  }
  // The basis mirrors the span composition in untransformed extents: the
  // target's border box minus its border/padding inset and the travel handle,
  // or the summed part extents when a delta basis is declared.
  const targetExtent = untransformedExtent(target);
  if (!Number.isFinite(targetExtent) || targetExtent <= 0) return null;
  const basisSpan = basisWay ?? targetExtent - basisLess;
  // Browsers round the edges of a scaled box to single precision. A layout unit is 1/64 px.
  const basisError = basisWay === undefined ? 0 : 0.005;
  if (!Number.isFinite(basisSpan) || basisSpan <= 0) return null;
  let basisDeltaSpan = basisSpan;
  if (deltaBasis) {
    // Summing getComputedStyle().width strings across flex panels is corrupted
    // by Blink's 6-significant-digit CSS serialization (e.g. "88.9844px" +
    // "356.016px" = 445.0004px vs exact LayoutUnit sum 445px), causing false
    // basis-changed cancellations whenever a panel crosses a power-of-10 width.
    // Normalize the exact summed border-box rect extent by the target's axis
    // scale so untransformed LayoutUnit sums remain exact and scale-invariant.
    const targetScale = rectSpan / targetExtent;
    if (!Number.isFinite(targetScale) || targetScale <= 0) return null;
    basisDeltaSpan = deltaSpan / targetScale;
    deltaError /= targetScale;
    if (!Number.isFinite(basisDeltaSpan) || basisDeltaSpan <= 0) return null;
  }
  return {
    origin,
    span,
    deltaSpan,
    sign: reverse ? -1 : 1,
    basisSpan,
    basisError,
    basisDeltaSpan,
    basisDeltaError: deltaBasis ? deltaError : basisError,
  };
}

/** Whether a contact that moved this far follows the axis, crosses it, or is still undecided. */
export function recognizeAxisDirection(
  horizontal: boolean,
  dx: number,
  dy: number
): 'pending' | 'accept' | 'yield' | 'invalid' {
  const main = Math.abs(horizontal ? dx : dy);
  const cross = Math.abs(horizontal ? dy : dx);
  if (!Number.isFinite(main) || !Number.isFinite(cross)) return 'invalid';
  // Proto UI's draft trial threshold, not an inferred Apple parameter.
  if (cross >= 4 && cross >= main) return 'yield';
  return main >= 4 && main > cross ? 'accept' : 'pending';
}
