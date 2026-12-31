import { webAnchors } from '@proto.ui/module-base';
import { arrowRoom, drawArrow, surfaceRest } from './surface-arrow';
import { composedParent, observeAnchorMotion } from './anchor-motion';
import {
  createTargetAlignmentLease,
  isHtmlElement as isElement,
  observeResizeBoxes,
  sameSizeMatch,
} from './target-alignment-host';
import { resolveWebInputOriginAnchor } from './input-origin-anchor';
import { observeRootSpace } from './root-space-observer';
import {
  createBorderBoxSizeLease,
  hasBorderBoxInlineClipping,
  measureBorderBoxInlineGutter,
} from './border-box-size-lease';
import { ownStyles, hasOwnedStyle } from './owned-style-lease';
import { createPlacementGlide, type PlacementGlide } from './placement-glide';
import {
  autoUpdate,
  computePosition,
  detectOverflow,
  flip,
  offset,
  platform as domPlatform,
  shift,
  size,
  type Dimensions,
  type Middleware,
  type Placement,
  type Platform,
  type VirtualElement,
} from '@floating-ui/dom';
import type {
  AnchoredPositionAlign,
  AnchoredPositionConfig,
  AnchoredPositionConnection,
  AnchoredPositionSide,
  TargetAlignmentStatus,
} from '@proto.ui/core';
import type { AnchoredPositionHost, AnchoredPositionHostLease } from '../caps';
import { anchorBox } from './anchored-position';

function toPlacement(config: AnchoredPositionConfig): Placement {
  return config.align === 'center' ? config.side : `${config.side}-${config.align}`;
}

function fromPlacement(placement: Placement): {
  side: AnchoredPositionSide;
  align: AnchoredPositionAlign;
} {
  const [side, align] = placement.split('-') as [AnchoredPositionSide, AnchoredPositionAlign?];
  return { side, align: align ?? 'center' };
}

function isStrictComposedAncestor(target: EventTarget | null, element: HTMLElement): boolean {
  for (let node = composedParent(element); node; node = composedParent(node)) {
    if (node === target) return true;
  }
  return false;
}

/** Capture newly scrollable ancestors without treating a panel's own scroll as geometry. */
function observePositionScroll(reference: HTMLElement, floating: HTMLElement, update: () => void) {
  const roots = new Set<Document | ShadowRoot>();
  let disposed = false;
  const onScroll = (event: Event) => {
    if (disposed) return;
    const path = event.composedPath();
    // Only the outermost observed root handles this propagation. Do not retain
    // Event identity: callers may legally dispatch the same Event again.
    for (let index = path.length - 1; index >= 0; index--) {
      if (!roots.has(path[index] as Document | ShadowRoot)) continue;
      if (event.currentTarget !== path[index]) return;
      break;
    }
    const origin = path[0] ?? event.target;
    if (
      !(
        origin === reference.ownerDocument ||
        origin === floating.ownerDocument ||
        isStrictComposedAncestor(origin, reference) ||
        isStrictComposedAncestor(origin, floating)
      )
    )
      return;
    update();
  };
  const refresh = () => {
    if (disposed) return;
    const next = new Set<Document | ShadowRoot>([reference.ownerDocument, floating.ownerDocument]);
    for (const element of [reference, floating]) {
      for (let node: Node | null = element; node; node = composedParent(node)) {
        if (node.nodeType === 11 && 'host' in node) next.add(node as ShadowRoot);
      }
    }
    for (const root of roots) {
      if (!next.has(root)) {
        root.removeEventListener('scroll', onScroll, true);
        roots.delete(root);
      }
    }
    for (const root of next) {
      if (!roots.has(root)) {
        root.addEventListener('scroll', onScroll, true);
        roots.add(root);
      }
    }
  };
  refresh();
  const view = reference.ownerDocument.defaultView;
  const viewportScroll = (event: Event) => {
    // 文档滚动已由捕获监听处理，冒泡至 window 时不可再求解一次。
    if (event.target === event.currentTarget) update();
  };
  view?.addEventListener('scroll', viewportScroll);
  view?.visualViewport?.addEventListener('scroll', viewportScroll);
  return {
    refresh,
    dispose() {
      disposed = true;
      view?.removeEventListener('scroll', viewportScroll);
      view?.visualViewport?.removeEventListener('scroll', viewportScroll);
      for (const root of roots) root.removeEventListener('scroll', onScroll, true);
      roots.clear();
    },
  };
}

/** Measures a surface without the room of its arrow and with what a motion hides of it. */
const surfacePlatform: Platform = {
  ...domPlatform,
  getDimensions(element) {
    const { width, height } = domPlatform.getDimensions(element) as Dimensions;
    const room = surfaceRest(element as HTMLElement);
    return { width: width - room.width, height: height - room.height };
  },
};

/** Only the first rect measurement uses natural size; size() must read the real capped box. */
function intrinsicPlatform(initial: Dimensions): Platform {
  let first = true;
  return {
    ...surfacePlatform,
    async getElementRects(input) {
      const rects = await domPlatform.getElementRects.call(this, input);
      if (!first) return rects;
      first = false;
      return { ...rects, floating: { ...rects.floating, ...initial } };
    },
  };
}

/**
 * Anchored geometry may exclude the anchor's own CSS translation. Interaction
 * transforms (hover lift, press-down) are decoration of the anchor surface;
 * when the consumer opts in via `excludeAnchorTranslation`, anchored surfaces
 * track layout position instead of the rendered surface. By default the host
 * measures the anchor's actual rendered geometry, so legitimate translations
 * (centering, application animation) keep floating placement where the user
 * sees the anchor.
 */
function virtualReferenceFor(anchor: HTMLElement) {
  return {
    getBoundingClientRect(): DOMRect {
      const rect = anchor.getBoundingClientRect();
      const shift = ownAnchorTranslation(anchor);
      return {
        x: rect.x - shift.x,
        y: rect.y - shift.y,
        left: rect.left - shift.x,
        top: rect.top - shift.y,
        right: rect.right - shift.x,
        bottom: rect.bottom - shift.y,
        width: rect.width,
        height: rect.height,
        toJSON: () => ({}),
      } as DOMRect;
    },
  };
}

/**
 * The anchor's own paint translation, not an ancestor's. `transform` matrices
 * do not include the independent CSS `translate` property, which still shifts
 * `getBoundingClientRect` and would otherwise move the popper basis.
 */
function ownAnchorTranslation(anchor: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  const view = anchor.ownerDocument?.defaultView;
  const readStyle =
    view?.getComputedStyle ?? (typeof getComputedStyle === 'function' ? getComputedStyle : null);
  if (typeof readStyle !== 'function') return { x, y };
  const style = readStyle(anchor);
  const transform = style.transform;
  const Matrix =
    view?.DOMMatrixReadOnly ??
    (typeof DOMMatrixReadOnly !== 'undefined' ? DOMMatrixReadOnly : undefined);
  if (transform && transform !== 'none' && Matrix) {
    const matrix = new Matrix(transform);
    x += matrix.m41;
    y += matrix.m42;
  }
  const translate = style.translate;
  if (translate && translate !== 'none') {
    const [tx, ty] = translate.trim().split(/\s+/);
    x += cssLengthToPx(tx, rectBasis(anchor, 'x'));
    y += cssLengthToPx(ty ?? '0px', rectBasis(anchor, 'y'));
  }
  return { x, y };
}

function rectBasis(anchor: HTMLElement, axis: 'x' | 'y'): number {
  const rect = anchor.getBoundingClientRect();
  return axis === 'x' ? rect.width : rect.height;
}

function cssLengthToPx(value: string | undefined, basis: number): number {
  const text = value?.trim();
  if (!text || text === 'none') return 0;
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? (text.endsWith('%') ? (n / 100) * basis : n) : 0;
}

/** A box of the viewport. It moves with nothing. */
function boxReference(element: HTMLElement, box: ReturnType<typeof anchorBox>) {
  const reference: VirtualElement = {
    contextElement: element,
    getBoundingClientRect: () => box,
  };
  return { element, reference, isLive: () => true };
}

function positionReference(anchor: HTMLElement, config: AnchoredPositionConfig) {
  return config.excludeAnchorTranslation === true ? virtualReferenceFor(anchor) : anchor;
}

/** A surface that has changed side stays there until its first side fits with this room, in px. */
const RETURN_ROOM = 16;

/** Hands on the anchor's place in the coordinates of the solve, and whether the surface has a box. */
const anchorPlace: Middleware = {
  name: 'anchorPlace',
  fn: ({ rects: { reference, floating } }) => ({
    data: { x: reference.x, y: reference.y, boxed: floating.width > 0 && floating.height > 0 },
  }),
};

const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;
/** Opens a box over its anchor to the opposite side when that has more room, with a little inertia. */
function towardsRoom(
  side: AnchoredPositionConfig['side'],
  boundary: 'clippingAncestors' | never[],
  moved: boolean
): Middleware {
  return {
    name: 'towardsRoom',
    async fn(state) {
      const now = fromPlacement(state.placement);
      if (now.side !== side) return {};
      const over = await detectOverflow(state, {
        elementContext: 'reference',
        boundary,
        rootBoundary: 'viewport',
      });
      const other = OPPOSITE[side];
      const gain = over[side] - over[other];
      if (gain <= (moved ? -RETURN_ROOM : 0)) return {};
      return { reset: { placement: state.placement.replace(side, other) as Placement } };
    },
  };
}

function middlewareFor(
  config: AnchoredPositionConfig,
  isCurrent: () => boolean,
  projected: ReturnType<typeof ownStyles>,
  placed: string | undefined,
  available?: (width: number, height: number) => void
): Middleware[] {
  const moved = placed !== undefined && placed !== toPlacement(config);
  // Any place on the first side but the drawn one is a way back.
  const back = (placement: string) =>
    moved && placement !== placed && fromPlacement(placement as Placement).side === config.side;
  const middleware: Middleware[] = [
    anchorPlace,
    offset(({ rects, placement }) => ({
      mainAxis: config.overAnchor
        ? -(/^(top|bottom)/.test(placement) ? rects.reference.height : rects.reference.width)
        : config.sideOffset,
      crossAxis: config.alignOffset,
    })),
  ];
  const boundary = config.collisionBoundary === 'viewport' ? [] : 'clippingAncestors';
  if (config.avoidCollisions) {
    middleware.push(
      config.overAnchor
        ? towardsRoom(config.side, boundary, moved)
        : flip(({ placement }) => ({
            boundary,
            rootBoundary: 'viewport',
            padding: config.collisionPadding + (back(placement) ? RETURN_ROOM : 0),
          })),
      shift({ boundary, rootBoundary: 'viewport', padding: config.collisionPadding })
    );
  }
  middleware.push(
    size({
      boundary,
      rootBoundary: 'viewport',
      padding: config.collisionPadding,
      apply({ availableWidth, availableHeight, rects, elements }) {
        if (!isCurrent()) return;
        available?.(availableWidth, availableHeight);
        if (!isCurrent()) return;
        const room = arrowRoom(elements.floating);
        for (const [name, value] of [
          ['--proto-ui-anchor-width', `${rects.reference.width}px`],
          ['--proto-ui-anchor-height', `${rects.reference.height}px`],
          ['--proto-ui-available-width', `${availableWidth + room.width}px`],
          ['--proto-ui-available-height', `${availableHeight + room.height}px`],
        ]) {
          if (!isCurrent()) return;
          if (!projected.write(name, value)) return;
        }
      },
    })
  );
  middleware.push({
    name: 'growthOrigin',
    fn({ x, y, placement, elements, rects: { reference, floating } }) {
      if (!isCurrent()) return {};
      const { side } = fromPlacement(placement);
      const vertical = side === 'top' || side === 'bottom';
      drawArrow(
        elements.floating,
        side,
        vertical ? reference.x + reference.width / 2 - x : reference.y + reference.height / 2 - y,
        vertical ? floating.width : floating.height,
        config.overAnchor ? {} : config
      );
      const along = (start: number, size: number, own: number, room: number) =>
        `${Math.min(room, Math.max(0, start + size / 2 - own))}px`;
      const origin = vertical
        ? `${along(reference.x, reference.width, x, floating.width)} ${side === 'top' ? '100%' : '0%'}`
        : `${side === 'left' ? '100%' : '0%'} ${along(reference.y, reference.height, y, floating.height)}`;
      projected.write('--proto-ui-transform-origin', origin);
      return {};
    },
  });
  return middleware;
}

/** Edge placement and used-box sizing share a lifetime, not a component policy. */
function createEdgeSizeLease(connection: AnchoredPositionConnection, current: () => boolean) {
  const descriptor = connection.sizeMatch!;
  const frame = connection.floating;
  const reference = descriptor.reference;
  const targets = descriptor.targets;
  const complete = isElement(frame) && isElement(reference) && targets.every(isElement);
  const valid =
    !connection.targetAlignment &&
    complete &&
    reference === connection.anchor &&
    targets.length > 0 &&
    new Set(targets).size === targets.length &&
    targets.every(
      (target) =>
        frame.contains(target as HTMLElement) &&
        target !== frame &&
        (target as HTMLElement).ownerDocument === frame.ownerDocument
    ) &&
    reference.ownerDocument === frame.ownerDocument;
  const pending = (
    reason: 'missing-target' | 'detached-target' = 'missing-target'
  ): TargetAlignmentStatus => ({ status: 'pending-target', reason });
  const missing = frame == null || reference == null || targets.some((target) => target == null);
  let terminal: TargetAlignmentStatus | null = valid
    ? null
    : missing
      ? pending()
      : { status: 'unavailable', reason: 'invalid-association' };
  const sizeLease = valid
    ? createBorderBoxSizeLease(reference, targets as HTMLElement[], current)
    : null;
  const frameStyle = valid ? ownStyles(frame) : null;
  let wroteWidth = false;
  let minimum = 0;
  const fail = (
    reason: 'invalid-geometry' | 'ownership-lost' | 'size-conflict'
  ): TargetAlignmentStatus => {
    sizeLease?.abort(reason);
    frameStyle?.restore();
    terminal = { status: 'unavailable', reason };
    return terminal;
  };
  const convert = (
    result: Exclude<ReturnType<NonNullable<typeof sizeLease>['prepare']>, { kind: 'prepared' }>
  ): TargetAlignmentStatus => {
    if (result.kind === 'pending') return pending();
    if (result.reason === 'detached-target') return pending('detached-target');
    return fail(result.reason);
  };
  return {
    observed: valid ? [reference, frame, ...(targets as HTMLElement[])] : [],
    prepare(): TargetAlignmentStatus | { width: number; height: number } {
      if (terminal) return terminal;
      if (!current() || !isElement(frame) || !sizeLease || !frameStyle)
        return pending('detached-target');
      if (!frameStyle.isCurrent()) return fail('ownership-lost');
      const prepared = sizeLease.prepare();
      if (prepared.kind !== 'prepared') return convert(prepared);
      const gutters = (targets as HTMLElement[]).map((target) =>
        measureBorderBoxInlineGutter(target, frame)
      );
      if (gutters.some((gutter) => gutter === null)) return fail('invalid-geometry');
      minimum = prepared.width + Math.max(...(gutters as number[]));
      if (!current()) return pending('detached-target');
      const frameWidth = frame.offsetWidth;
      if (!current()) return pending('detached-target');
      if (wroteWidth || frameWidth < minimum) {
        // Preserve authored sizing. CSS resolves min/max constraints; verify()
        // certifies the used box instead of a minimum overriding an author cap.
        if (
          !wroteWidth &&
          ((frame.style.getPropertyValue('width') && !hasOwnedStyle(frame, 'width')) ||
            (frame.style.getPropertyValue('inline-size') && !hasOwnedStyle(frame, 'inline-size')))
        )
          return fail('size-conflict');
        const style = frame.ownerDocument.defaultView?.getComputedStyle(frame);
        if (!style) return fail('invalid-geometry');
        const chrome =
          style.boxSizing === 'border-box'
            ? 0
            : Number.parseFloat(style.paddingLeft) +
              Number.parseFloat(style.paddingRight) +
              Number.parseFloat(style.borderLeftWidth) +
              Number.parseFloat(style.borderRightWidth);
        const width = minimum - chrome;
        if (!Number.isFinite(width) || chrome < 0) return fail('invalid-geometry');
        if (width <= 0) return fail('size-conflict');
        if (!frameStyle.write('width', `${width}px`)) return fail('ownership-lost');
        wroteWidth = true;
      }
      return { width: prepared.width, height: prepared.height };
    },
    verify(
      available: { width: number; height: number } | null
    ): TargetAlignmentStatus | { status: 'reference-changed' } {
      if (terminal) return terminal;
      if (!current() || !isElement(frame) || !sizeLease || !frameStyle)
        return pending('detached-target');
      if (!frameStyle.isCurrent()) return fail('ownership-lost');
      const verified = sizeLease.verify();
      if (verified.kind === 'reference-changed') return { status: 'reference-changed' };
      if (verified.kind !== 'matched') return convert(verified);
      if (!Number.isFinite(frame.offsetWidth) || !Number.isFinite(frame.offsetHeight))
        return fail('invalid-geometry');
      if (frame.offsetWidth <= 0 || frame.offsetHeight <= 0) return pending();
      if (
        frame.offsetWidth + 1 < minimum ||
        (available &&
          (frame.offsetWidth > available.width + 1 || frame.offsetHeight > available.height + 1))
      )
        return fail('size-conflict');
      for (const target of targets as HTMLElement[]) {
        const clipped = hasBorderBoxInlineClipping(target, frame);
        if (clipped !== false) return fail(clipped === null ? 'invalid-geometry' : 'size-conflict');
      }
      return { status: 'applied' };
    },
    fail,
    dispose() {
      sizeLease?.restore();
      frameStyle?.restore();
    },
  };
}

// computePosition yields before writing coordinates. A portaled custom element
// is still in normal flow at the end of the document during that gap, and WC
// entry focus scrolls it into view even when preventScroll is requested. The
// later fixed coordinates are then solved against the scrolled anchor and stay
// outside the viewport. Pin the configured strategy inside the viewport before
// the first await so focus cannot move the document.
function pinAnchoredStrategy(
  floating: HTMLElement,
  anchor: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>,
  config: AnchoredPositionConfig,
  styles: ReturnType<typeof ownStyles>,
  isCurrent: () => boolean
) {
  const { side, align, sideOffset, alignOffset } = config;
  const vertical = side === 'top' || side === 'bottom';
  const rtl =
    vertical && floating.ownerDocument.defaultView?.getComputedStyle(floating).direction === 'rtl';
  const fraction = align === 'center' ? 0.5 : (align === 'end') !== rtl ? 1 : 0;
  const width = floating.offsetWidth;
  const height = floating.offsetHeight;
  const x = vertical
    ? anchor.left + (anchor.width - width) * fraction + (rtl ? -alignOffset : alignOffset)
    : side === 'left'
      ? anchor.left - width - sideOffset
      : anchor.right + sideOffset;
  const y = !vertical
    ? anchor.top + (anchor.height - height) * fraction + alignOffset
    : side === 'top'
      ? anchor.top - height - sideOffset
      : anchor.bottom + sideOffset;
  const root = floating.getRootNode() as Document | ShadowRoot;
  // A hidden element cannot keep focus. A reopened surface may already have it when it is placed.
  const hide = !floating.contains(root.activeElement ?? null);
  for (const [name, value] of [
    ...(hide ? [['visibility', 'hidden']] : []),
    ['position', config.strategy],
    ['left', `${x}px`],
    ['top', `${y}px`],
  ]) {
    if (!isCurrent() || !styles.write(name, value)) return false;
  }
  return isCurrent();
}

function publishPlacement(
  floating: HTMLElement,
  result: Awaited<ReturnType<typeof computePosition>>,
  glide: PlacementGlide,
  isCurrent: () => boolean,
  pin: ReturnType<typeof ownStyles> | undefined
) {
  const { boxed, ...anchor } = result.middlewareData.anchorPlace as {
    x: number;
    y: number;
    boxed: boolean;
  };
  const { placement } = result;
  const { x, y } = glide.solve({ x: result.x, y: result.y, anchor, placement, boxed });
  // A custom element can retire its positioning lease from any setter.
  for (const [name, value] of [
    ['position', result.strategy],
    ['left', `${x}px`],
    ['top', `${y}px`],
  ]) {
    if (!isCurrent()) return;
    if (pin) {
      if (!pin.write(name, value)) return;
    } else if (floating.style.getPropertyValue(name) !== value)
      floating.style.setProperty(name, value);
  }
  if (!isCurrent()) return;
  // 保留最终坐标，待 side 和 align 也就绪后再恢复原有可见性。
  for (const name of ['position', 'left', 'top']) pin?.release(name);
  glide.drawn();
  const resolved = fromPlacement(result.placement);
  if (!isCurrent()) return;
  if (floating.dataset.side !== resolved.side) floating.dataset.side = resolved.side;
  if (!isCurrent()) return;
  if (floating.dataset.align !== resolved.align) floating.dataset.align = resolved.align;
  if (isCurrent()) return { ...resolved, strategy: result.strategy };
}

function createEdgeAnchoredPositionHost(): AnchoredPositionHost {
  return {
    attach(initial): AnchoredPositionHostLease {
      let connection = initial;
      let disposed = false;
      let generation = 0;
      let restartEpoch = 0;
      let cleanup: (() => void) | null = null;
      let sizingEpoch = 0;
      let sizing: ReturnType<typeof createEdgeSizeLease> | null = null;
      let sizeObservers: ResizeObserver[] = [];
      let strategyPin: ReturnType<typeof ownStyles> | null = null;
      let natural: Dimensions | undefined;
      let projectedSize: ReturnType<typeof ownStyles> | null = null;
      let glide: PlacementGlide | null = null;
      let scrollObservation: ReturnType<typeof observePositionScroll> | null = null;
      let motion: ReturnType<typeof observeAnchorMotion> | null = null;
      const invalidate = () => {
        if (motion) motion.invalidate(position);
        else void position();
      };
      const retireProjectedSize = () => {
        const previous = projectedSize;
        projectedSize = null;
        previous?.restore();
      };
      const retireStrategyPin = () => {
        const previous = strategyPin;
        strategyPin = null;
        previous?.restore();
      };
      const retireSizing = () => {
        sizingEpoch++;
        for (const observer of sizeObservers) observer.disconnect();
        sizeObservers = [];
        const previous = sizing;
        sizing = null;
        previous?.dispose();
      };
      const referenceFor = (anchor: unknown, config: AnchoredPositionConfig) => {
        const { floating } = connection;
        if (config.x !== undefined && config.y !== undefined && isElement(floating))
          return boxReference(
            floating.ownerDocument.documentElement,
            anchorBox(config.x, config.y, config.anchorWidth, config.anchorHeight)
          );
        if (isElement(anchor))
          return {
            element: anchor,
            reference: positionReference(anchor, config),
            isLive: () => true,
          };
        return resolveWebInputOriginAnchor(anchor);
      };

      const position = async (moving = false) => {
        const current = connection;
        const { anchor, floating, config } = current;
        const version = ++generation;
        const reference = referenceFor(anchor, config);
        const isCurrent = () =>
          !disposed &&
          version === generation &&
          !!reference?.isLive() &&
          (!projectedSize || projectedSize.isCurrent()) &&
          (!strategyPin || strategyPin.isCurrent());
        if (disposed) return;
        if (!reference || !isElement(floating)) {
          if (current.sizeMatch && version === generation) {
            const ownSizing = sizing;
            const prepared = ownSizing?.prepare();
            if (!disposed && version === generation && ownSizing === sizing)
              current.onSizeMatch?.(
                prepared && 'status' in prepared
                  ? prepared
                  : { status: 'pending-target', reason: 'missing-target' }
              );
          }
          return;
        }
        if (!moving) {
          scrollObservation?.refresh();
          motion?.refresh();
        }
        if (sizing) retireProjectedSize();
        if (!isCurrent()) return;
        const ownProjection = projectedSize ?? ownStyles(floating);
        projectedSize = ownProjection;
        if (glide?.surface !== floating) {
          glide?.dispose();
          glide = createPlacementGlide(floating);
        }
        const ownGlide = glide;
        if (!ownGlide.positioned || floating.style.position !== config.strategy || strategyPin) {
          const pin = (strategyPin ??= ownStyles(floating));
          try {
            if (
              !pinAnchoredStrategy(
                floating,
                reference.reference.getBoundingClientRect(),
                config,
                pin,
                isCurrent
              )
            )
              return;
          } catch {
            if (isCurrent()) retireStrategyPin();
            return;
          }
        }
        if (!isCurrent()) return;
        if (sizing) {
          const ownSizing = sizing;
          const ownsSizing = () => isCurrent() && ownSizing === sizing;
          for (let pass = 0; pass < 4; pass++) {
            if (!ownsSizing()) return;
            const prepared = ownSizing.prepare();
            if ('status' in prepared) {
              if (isCurrent()) current.onSizeMatch?.(prepared);
              return;
            }
            let available: { width: number; height: number } | null = null;
            let result: Awaited<ReturnType<typeof computePosition>>;
            try {
              result = await computePosition(reference.reference, floating, {
                placement: toPlacement(config),
                strategy: config.strategy,
                platform: surfacePlatform,
                middleware: middlewareFor(
                  config,
                  isCurrent,
                  ownProjection,
                  ownGlide.placement,
                  (width, height) => {
                    available = { width, height };
                  }
                ),
              });
            } catch (error) {
              if (ownsSizing()) current.onSizeMatch?.(ownSizing.fail('invalid-geometry'));
              return;
            }
            if (!ownsSizing()) return;
            const verified = ownSizing.verify(available);
            if (verified.status === 'reference-changed') continue;
            if (verified.status !== 'applied') {
              if (isCurrent()) current.onSizeMatch?.(verified);
              return;
            }
            const resolved = publishPlacement(
              floating,
              result,
              ownGlide,
              ownsSizing,
              strategyPin ?? undefined
            );
            if (!resolved) return;
            retireStrategyPin();
            if (!ownsSizing()) return;
            // Installing fixed/absolute placement may itself alter containing
            // layout. Certify the resulting used boxes, not only the solve input.
            const placed = ownSizing.verify(available);
            if (placed.status === 'reference-changed') continue;
            if (placed.status !== 'applied') {
              if (isCurrent()) current.onSizeMatch?.(placed);
              return;
            }
            if (!ownsSizing()) return;
            current.onResolved?.(resolved);
            if (!ownsSizing()) return;
            // The resolved callback is a reentrant owner boundary too.
            const delivered = ownSizing.verify(available);
            if (delivered.status === 'reference-changed') continue;
            if (ownsSizing()) current.onSizeMatch?.(delivered);
            return;
          }
          if (ownsSizing()) current.onSizeMatch?.(ownSizing.fail('invalid-geometry'));
          return;
        }
        // Available space is an output, not the natural content size used by
        // flip. Measure against authored styles, then restore the live viewport
        // and its actual native offsets before the first asynchronous boundary.
        // Keeping the style claims throughout prevents an equal-valued successor
        // from being overwritten by this measurement's continuation.
        const scroll = { left: floating.scrollLeft, top: floating.scrollTop };
        const measurement = { changed: false, restored: false };
        const room = surfaceRest(floating);
        let naturalDimensions: Dimensions | undefined;
        let failed = false;
        try {
          // 仅复用仍等于自然尺寸且没有溢出的盒。内容、上限或换边样式改变
          // 实际尺寸时，仍须按作者样式重新测量，显式更新也始终重新测量。
          if (
            moving &&
            natural &&
            floating.offsetWidth === Math.round(natural.width + room.width) &&
            floating.offsetHeight === Math.round(natural.height + room.height) &&
            floating.scrollWidth <= floating.clientWidth &&
            floating.scrollHeight <= floating.clientHeight
          ) {
            naturalDimensions = natural;
          }
          naturalDimensions ??= ownProjection.withBaseline(
            () => {
              const measured = domPlatform.getDimensions(floating);
              // The DOM provider is synchronous (CSS/offset dimensions). Its public
              // Platform type also admits custom asynchronous providers; never leave
              // a native viewport uncapped while awaiting one of those.
              if ('then' in measured)
                throw new TypeError('Floating UI DOM dimensions must be synchronous');
              return {
                width: measured.width - room.width,
                height: measured.height - room.height,
              };
            },
            isCurrent,
            measurement
          );
        } catch {
          failed = true;
        } finally {
          if (
            measurement.changed &&
            measurement.restored &&
            isCurrent() &&
            (floating.scrollLeft !== scroll.left || floating.scrollTop !== scroll.top)
          ) {
            try {
              floating.scrollTo({ left: scroll.left, top: scroll.top, behavior: 'instant' });
            } catch {
              try {
                floating.scrollLeft = scroll.left;
                floating.scrollTop = scroll.top;
              } catch {
                /* Best-effort viewport offset restore. */
              }
            }
          }
        }
        if (failed || !naturalDimensions || !isCurrent()) {
          if (failed && isCurrent()) retireStrategyPin();
          return;
        }
        natural = naturalDimensions;
        let result: Awaited<ReturnType<typeof computePosition>>;
        try {
          result = await computePosition(reference.reference, floating, {
            placement: toPlacement(config),
            strategy: config.strategy,
            middleware: middlewareFor(config, isCurrent, ownProjection, ownGlide.placement),
            platform: intrinsicPlatform(naturalDimensions),
          });
        } catch {
          if (isCurrent()) retireStrategyPin();
          return;
        }
        if (!isCurrent()) return;
        const resolved = publishPlacement(
          floating,
          result,
          ownGlide,
          isCurrent,
          strategyPin ?? undefined
        );
        if (!resolved) return;
        retireStrategyPin();
        if (isCurrent()) current.onResolved?.(resolved);
      };

      const retireAll = () => {
        generation++;
        restartEpoch++;
        glide?.dispose();
        glide = null;
        retireSizing();
        retireStrategyPin();
        retireProjectedSize();
        cleanup?.();
        cleanup = null;
      };
      const restart = () => {
        const epoch = ++restartEpoch;
        cleanup?.();
        cleanup = null;
        retireSizing();
        retireStrategyPin();
        retireProjectedSize();
        if (disposed || epoch !== restartEpoch) return;
        if (connection.sizeMatch) {
          const currentSizing = sizingEpoch;
          sizing = createEdgeSizeLease(
            connection,
            () => !disposed && currentSizing === sizingEpoch
          );
          const view = isElement(connection.floating)
            ? connection.floating.ownerDocument.defaultView
            : null;
          sizeObservers = observeResizeBoxes(view, sizing.observed, () => {
            if (!disposed && currentSizing === sizingEpoch) invalidate();
          });
        }
        const { anchor, floating } = connection;
        const reference = referenceFor(anchor, connection.config);
        if (!reference || !isElement(floating)) {
          if (connection.sizeMatch) void position();
          return;
        }
        const live = () => !disposed && epoch === restartEpoch;
        let queued: number | undefined;
        const follow = () => {
          if (!live()) return;
          const version = generation;
          const current = () =>
            live() &&
            version === generation &&
            reference.isLive() &&
            !strategyPin &&
            !!projectedSize?.isCurrent();
          // 仅视口固定定位与 client rect 共用坐标系。其余包含块仍由平台换算。
          if (
            current() &&
            connection.config.strategy === 'fixed' &&
            !floating.offsetParent &&
            reference.element.ownerDocument === floating.ownerDocument
          ) {
            const active = referenceFor(connection.anchor, connection.config);
            if (active) {
              const { left: x, top: y } = active.reference.getBoundingClientRect();
              glide?.follow({ x, y }, current);
            }
          }
          if (!live() || generation !== version || queued === version) return;
          queued = version;
          queueMicrotask(() => {
            if (!live() || generation !== version) return;
            queued = undefined;
            void position(true);
          });
        };
        // 首次定位与显式更新同步启动。IntersectionObserver 在滚动后的回声
        // 与运动采样共用上一次几何，避免对已跟随的锚点再次求解。
        const update = (event?: Event) => {
          if (!live()) return;
          if (motion && !event && !sizing) motion.check();
          else invalidate();
        };
        const stopAuto = autoUpdate(reference.reference, floating, update, {
          animationFrame: false,
          ancestorScroll: reference.element.ownerDocument !== floating.ownerDocument,
        });
        if (disposed || epoch !== restartEpoch) {
          stopAuto();
          return;
        }
        const ownMotion = observeAnchorMotion(reference.element, floating, follow);
        const stopRoot = observeRootSpace(reference.element.ownerDocument, () => {
          if (live()) invalidate();
        });
        // autoUpdate records overflow ancestors only once. A scroller that
        // becomes overflow:auto after the popup opens (nested demo panes)
        // never notifies that list, so the fixed popper keeps its pre-scroll
        // coordinates. Capture only scrolls that can move this reference or
        // floating box. Re-solving for its own content scroll would briefly
        // release the available-size cap and clamp its native scroll offset.
        // Native scroll is not composed, so observe the relevant shadow roots
        // as well as the document; a composed event is handled only once.
        const ownScroll = observePositionScroll(reference.element, floating, () =>
          ownMotion.invalidate()
        );
        const stopInvalidation =
          resolveWebInputOriginAnchor(anchor)?.subscribeInvalidation(retireAll);
        const teardown = () => {
          webAnchors.delete(floating);
          stopAuto();
          ownMotion.dispose();
          if (motion === ownMotion) motion = null;
          stopRoot();
          stopInvalidation?.();
          ownScroll.dispose();
          if (scrollObservation === ownScroll) scrollObservation = null;
        };
        if (disposed || epoch !== restartEpoch) {
          teardown();
          return;
        }
        webAnchors.set(floating, reference.element);
        motion = ownMotion;
        scrollObservation = ownScroll;
        cleanup = teardown;
      };

      restart();

      return {
        update(next) {
          if (disposed) return;
          generation += 1;
          const targetsChanged =
            !Object.is(connection.anchor, next.anchor) ||
            !Object.is(connection.floating, next.floating) ||
            Boolean(connection.targetAlignment) !== Boolean(next.targetAlignment) ||
            !sameSizeMatch(connection.sizeMatch, next.sizeMatch);
          const moved = (['x', 'y', 'anchorWidth', 'anchorHeight'] as const).some(
            (name) => connection.config[name] !== next.config[name]
          );
          if (moved || !Object.is(connection.anchor, next.anchor)) {
            // Another anchor is a new opening, so the surface appears in its place.
            glide?.dispose();
            glide = null;
          }
          connection = next;
          // A new explicit sizing connection is a new owner generation even
          // when its element identities stay equal. Reentrant config/status
          // handoffs must not leave the prior synchronous size writer current.
          if (targetsChanged || moved || next.sizeMatch) restart();
          else invalidate();
        },
        requestUpdate() {
          invalidate();
        },
        dispose() {
          disposed = true;
          retireAll();
        },
      };
    },
  };
}

/** Both policies share one host capability; the descriptor selects geometry, not a component. */
export function createFloatingUiAnchoredPositionHost(): AnchoredPositionHost {
  const edge = createEdgeAnchoredPositionHost();
  return {
    supportsTargetAlignment: true,
    supportsSizeMatch: true,
    attach(initial) {
      let connection = initial;
      let disposed = false;
      const acquire = (next: AnchoredPositionConnection) =>
        next.targetAlignment && !next.sizeMatch
          ? createTargetAlignmentLease(next)
          : edge.attach(next);
      let lease: ReturnType<typeof acquire> | null = acquire(initial);
      let generation = 0;
      return {
        update(next) {
          if (disposed) return;
          const changed =
            Boolean(connection.targetAlignment && !connection.sizeMatch) !==
            Boolean(next.targetAlignment && !next.sizeMatch);
          connection = next;
          if (!changed && lease) {
            lease.update(next);
            return;
          }
          const request = ++generation;
          const previous = lease;
          lease = null;
          previous?.dispose();
          if (disposed || request !== generation || connection !== next) return;
          const acquired = acquire(next);
          if (disposed || request !== generation || connection !== next) acquired.dispose();
          else lease = acquired;
        },
        requestUpdate() {
          if (!disposed) lease?.requestUpdate();
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          generation++;
          const previous = lease;
          lease = null;
          previous?.dispose();
        },
      };
    },
  };
}
