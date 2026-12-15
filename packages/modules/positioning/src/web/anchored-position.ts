import type { LayoutFrame, ViewStamp } from './view-geometry';

export type OverlayPlacement = 'top' | 'right' | 'bottom' | 'left';
export type OverlayAlign = 'start' | 'center' | 'end';
export interface PositionSample extends ViewStamp {
  readonly x: number;
  readonly y: number;
  readonly placement: OverlayPlacement;
  readonly align: OverlayAlign;
  readonly availableWidth: number;
  readonly availableHeight: number;
  readonly anchored: boolean;
}
export interface PositionOptions {
  placement?: OverlayPlacement;
  align?: OverlayAlign;
  strategy?: 'fixed' | 'absolute';
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;
  x?: number;
  y?: number;
}

const OPPOSITE = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function measurePosition(
  frame: LayoutFrame,
  anchor: HTMLElement | undefined,
  options: PositionOptions
): PositionSample | undefined {
  if (!frame.measurable) return;
  const { root, bounds, generation, revision } = frame;
  const doc = root.ownerDocument;
  const { clientWidth: width, clientHeight: height } = doc.documentElement;
  const {
    align = 'center',
    strategy = 'fixed',
    sideOffset = 0,
    alignOffset = 0,
    collisionPadding = 0,
    avoidCollisions = true,
  } = options;
  const padding = Math.max(0, collisionPadding);
  let placement = options.placement ?? 'bottom';
  const a =
    options.x !== undefined && options.y !== undefined
      ? {
          left: options.x,
          right: options.x,
          top: options.y,
          bottom: options.y,
          width: 0,
          height: 0,
        }
      : anchor?.getClientRects().length
        ? anchor.getBoundingClientRect()
        : undefined;
  if (!a || ![a.left, a.top, sideOffset, alignOffset, padding].every(Number.isFinite)) {
    return {
      generation,
      revision,
      x: bounds.left,
      y: bounds.top,
      placement,
      align,
      availableWidth: width,
      availableHeight: height,
      anchored: false,
    };
  }
  const space = {
    top: a.top - padding - sideOffset,
    bottom: height - a.bottom - padding - sideOffset,
    left: a.left - padding - sideOffset,
    right: width - a.right - padding - sideOffset,
  };
  const vertical = placement === 'top' || placement === 'bottom';
  const other = OPPOSITE[placement];
  if (
    avoidCollisions &&
    space[placement] < (vertical ? bounds.height : bounds.width) &&
    space[other] > space[placement]
  )
    placement = other;
  const frac = align === 'start' ? 0 : align === 'end' ? 1 : 0.5;
  let x = vertical
    ? a.left + (a.width - bounds.width) * frac + alignOffset
    : placement === 'left'
      ? a.left - bounds.width - sideOffset
      : a.right + sideOffset;
  let y = vertical
    ? placement === 'top'
      ? a.top - bounds.height - sideOffset
      : a.bottom + sideOffset
    : a.top + (a.height - bounds.height) * frac + alignOffset;
  if (avoidCollisions) {
    if (vertical) x = clamp(x, padding, width - bounds.width - padding);
    else y = clamp(y, padding, height - bounds.height - padding);
  }
  root.style.position = strategy;
  if (strategy === 'absolute') {
    const parent = root.offsetParent;
    const view = doc.defaultView;
    if (
      parent &&
      view &&
      parent instanceof view.HTMLElement &&
      (parent !== doc.body || view.getComputedStyle(parent).position !== 'static')
    ) {
      const origin = parent.getBoundingClientRect();
      x += parent.scrollLeft - origin.left - parent.clientLeft;
      y += parent.scrollTop - origin.top - parent.clientTop;
    } else {
      x += view?.scrollX ?? 0;
      y += view?.scrollY ?? 0;
    }
  }
  root.style.left = `${x}px`;
  root.style.top = `${y}px`;
  return {
    generation,
    revision,
    x,
    y,
    placement,
    align,
    availableWidth: Math.max(0, vertical ? width - 2 * padding : space[placement]),
    availableHeight: Math.max(0, vertical ? space[placement] : height - 2 * padding),
    anchored: true,
  };
}
