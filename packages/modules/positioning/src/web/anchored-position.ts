import { ownAnchorTranslation } from './anchor-translation';
import { arrowRoom, drawArrow, surfaceRest, type ArrowOptions } from './surface-arrow';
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
export interface PositionOptions extends ArrowOptions {
  placement?: OverlayPlacement;
  align?: OverlayAlign;
  strategy?: 'fixed' | 'absolute';
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  overAnchor?: boolean;
  /** Places the surface as if the anchor had no translation of its own. */
  excludeAnchorTranslation?: boolean;
  collisionPadding?: number;
  x?: number;
  y?: number;
  /** `false` leaves the point out, so the anchor part counts. */
  atPoint?: boolean;
  anchorWidth?: number;
  anchorHeight?: number;
}

const OPPOSITE = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/**
 * The size without a transform, such as the scale of an entrance, and without the arrow, but with
 * what a motion hides of it. A close box keeps its fraction.
 */
function layoutSize(root: HTMLElement, box: { width: number; height: number }) {
  const size = (drawn: number, laidOut: number) =>
    laidOut && Math.abs(drawn - laidOut) >= 1 ? laidOut : drawn;
  const room = surfaceRest(root);
  return {
    width: size(box.width, root.offsetWidth) - room.width,
    height: size(box.height, root.offsetHeight) - room.height,
  };
}

/** The anchor that `x` and `y` give: a point, or a box with its top left corner there. */
export function anchorBox(x: number, y: number, ownWidth = 0, ownHeight = 0) {
  const [width, height] = [Math.max(0, ownWidth), Math.max(0, ownHeight)];
  return { x, y, left: x, top: y, right: x + width, bottom: y + height, width, height };
}

function anchorRect(anchor: HTMLElement, atRest: boolean) {
  const { left, top, width, height } = anchor.getBoundingClientRect();
  const shift = atRest ? ownAnchorTranslation(anchor) : { x: 0, y: 0 };
  return anchorBox(left - shift.x, top - shift.y, width, height);
}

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
    sideOffset: gap = 0,
    overAnchor = false,
    alignOffset = 0,
    collisionPadding = 0,
    avoidCollisions = true,
  } = options;
  const padding = Math.max(0, collisionPadding);
  let placement = options.placement ?? 'bottom';
  const a =
    options.atPoint !== false && options.x !== undefined && options.y !== undefined
      ? anchorBox(options.x, options.y, options.anchorWidth, options.anchorHeight)
      : anchor?.getClientRects().length
        ? anchorRect(anchor, options.excludeAnchorTranslation === true)
        : undefined;
  if (!a || ![a.right, a.bottom, gap, alignOffset, padding].every(Number.isFinite)) {
    drawArrow(root, placement, 0, 0, {});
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
  const vertical = placement === 'top' || placement === 'bottom';
  const sideOffset = overAnchor ? -(vertical ? a.height : a.width) : gap;
  const space = {
    top: a.top - padding - sideOffset,
    bottom: height - a.bottom - padding - sideOffset,
    left: a.left - padding - sideOffset,
    right: width - a.right - padding - sideOffset,
  };
  let own = layoutSize(root, bounds);
  const other = OPPOSITE[placement];
  if (
    avoidCollisions &&
    (overAnchor || space[placement] < (vertical ? own.height : own.width)) &&
    space[other] > space[placement]
  )
    placement = other;
  const availableWidth = Math.max(0, vertical ? width - 2 * padding : space[placement]);
  const availableHeight = Math.max(0, vertical ? space[placement] : height - 2 * padding);
  // The part's own styles may limit or match its size by these, so its box is read again.
  const project = (values: Record<string, string>) => {
    let changed = false;
    for (const [name, value] of Object.entries(values)) {
      if (root.style.getPropertyValue(`--proto-ui-${name}`) === value) continue;
      root.style.setProperty(`--proto-ui-${name}`, value);
      changed = true;
    }
    return changed;
  };
  const room = arrowRoom(root);
  if (
    project({
      'anchor-width': `${a.width}px`,
      'anchor-height': `${a.height}px`,
      'available-width': `${availableWidth + room.width}px`,
      'available-height': `${availableHeight + room.height}px`,
    })
  )
    own = layoutSize(root, root.getBoundingClientRect());
  const frac = align === 'start' ? 0 : align === 'end' ? 1 : 0.5;
  let x = vertical
    ? a.left + (a.width - own.width) * frac + alignOffset
    : placement === 'left'
      ? a.left - own.width - sideOffset
      : a.right + sideOffset;
  let y = vertical
    ? placement === 'top'
      ? a.top - own.height - sideOffset
      : a.bottom + sideOffset
    : a.top + (a.height - own.height) * frac + alignOffset;
  if (avoidCollisions) {
    if (vertical) x = clamp(x, padding, width - own.width - padding);
    else y = clamp(y, padding, height - own.height - padding);
  }
  const origin = (start: number, size: number, at: number, room: number) =>
    `${clamp(start + size / 2 - at, 0, room)}px`;
  project({
    'transform-origin': vertical
      ? `${origin(a.left, a.width, x, own.width)} ${placement === 'top' ? '100%' : '0%'}`
      : `${placement === 'left' ? '100%' : '0%'} ${origin(a.top, a.height, y, own.height)}`,
  });
  drawArrow(
    root,
    placement,
    vertical ? a.left + a.width / 2 - x : a.top + a.height / 2 - y,
    vertical ? own.width : own.height,
    overAnchor ? {} : options
  );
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
    availableWidth,
    availableHeight,
    anchored: true,
  };
}
