export type ToastMeasuredSize = { width: number; height: number };

/** Rounds natural layout measurements to half-pixel steps so layout jitter does not animate. */
export function roundToastMeasurement(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 2) / 2;
}

function parsePx(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(-?(?:\d+\.?\d*|\.\d+))px$/i.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function computedBorderBoxExtent(
  style: CSSStyleDeclaration | null | undefined,
  horizontal: boolean
): number {
  if (!style) return 0;
  const specified = parsePx(horizontal ? style.width : style.height);
  if (specified === null || specified <= 0) return 0;
  if (style.boxSizing === 'border-box') return specified;
  const before = parsePx(horizontal ? style.paddingLeft : style.paddingTop) ?? 0;
  const after = parsePx(horizontal ? style.paddingRight : style.paddingBottom) ?? 0;
  const borderBefore = parsePx(horizontal ? style.borderLeftWidth : style.borderTopWidth) ?? 0;
  const borderAfter = parsePx(horizontal ? style.borderRightWidth : style.borderBottomWidth) ?? 0;
  return (
    specified +
    Math.max(0, before) +
    Math.max(0, after) +
    Math.max(0, borderBefore) +
    Math.max(0, borderAfter)
  );
}

/**
 * Reads the untransformed border-box size of a host element in CSS pixels.
 * `getComputedStyle` reports layout size (independent of transform), with a
 * bounding-rect fallback for environments that do not resolve computed lengths.
 * Detached, headless, or DOM-free hosts measure as zero.
 */
export function measureToastElement(target: unknown): ToastMeasuredSize {
  if (!target || typeof target !== 'object') return { width: 0, height: 0 };
  const element = target as Element;
  if (typeof (element as Partial<Element>).getBoundingClientRect !== 'function') {
    return { width: 0, height: 0 };
  }
  const view =
    element.ownerDocument?.defaultView ??
    (typeof window !== 'undefined' ? (window as Window) : null);
  let computedWidth = 0;
  let computedHeight = 0;
  try {
    const style = view?.getComputedStyle?.(element) ?? null;
    if (style?.display === 'none') return { width: 0, height: 0 };
    computedWidth = computedBorderBoxExtent(style, true);
    computedHeight = computedBorderBoxExtent(style, false);
  } catch {
    computedWidth = 0;
    computedHeight = 0;
  }
  let rectWidth = 0;
  let rectHeight = 0;
  if (computedWidth <= 0 || computedHeight <= 0) {
    try {
      const rect = element.getBoundingClientRect();
      rectWidth = typeof rect.width === 'number' && Number.isFinite(rect.width) ? rect.width : 0;
      rectHeight =
        typeof rect.height === 'number' && Number.isFinite(rect.height) ? rect.height : 0;
    } catch {
      rectWidth = 0;
      rectHeight = 0;
    }
  }
  return {
    width: roundToastMeasurement(computedWidth > 0 ? computedWidth : rectWidth),
    height: roundToastMeasurement(computedHeight > 0 ? computedHeight : rectHeight),
  };
}
