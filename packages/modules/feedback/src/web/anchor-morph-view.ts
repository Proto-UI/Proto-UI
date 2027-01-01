import type { Spring } from '@proto.ui/core';
import { webAnchors } from '@proto.ui/module-base';
import { copyLabel } from './label-copy';
import {
  createAnchorMorph,
  meltField,
  meltOutline,
  type Box,
  type MorphField,
  type MorphShape,
} from './anchor-morph';

/** Draws the body of a panel while it is not a box. All places are px of the layer. */
export type MorphPainter = {
  readonly element: HTMLElement;
  paint(field: MorphField, shape: MorphShape): void;
  /**
   * The value of `filter` that bends and blurs the content of the root, or nothing. A place of the
   * layer is `at` plus `scale` times a place of the root.
   */
  bend?(
    field: MorphField,
    shape: MorphShape,
    at: Readonly<{ x: number; y: number }>
  ): string | null;
  release(): void;
};
export type MorphStage = Readonly<{ root: Element; rest: Box; area: Omit<Box, 'radius'> }>;
/** Null leaves the drawing to the plain fill. */
export type MorphPaint = (stage: MorphStage) => MorphPainter | null;
const paints = new WeakMap<object, MorphPaint>();
/** Offers the drawing of a root's body. One owner at a time. */
export function offerMorphPaint(root: object, paint: MorphPaint): () => void {
  paints.set(root, paint);
  return () => {
    if (paints.get(root) === paint) paints.delete(root);
  };
}

/** Room around both pieces for the overshoot, the blur of the outline and the shadow. */
const ROOM = 80;
/** The control gives way to the drop within the first share of the way. */
const HANDOVER = 0.03;
/** Its label stays in the drop for longer, about 40 ms, and gets blurred, in px for the whole way. */
const LABEL = { share: 0.18, blur: 18 };

/** The anchor of the positioned element that holds the root, or the root's own. */
export function anchorOf(root: Element): HTMLElement | null {
  for (let node: Node | null = root; node; ) {
    const anchor = webAnchors.get(node) as HTMLElement | undefined;
    if (anchor) return anchor.isConnected ? anchor : null;
    node =
      node.parentNode ?? (node.nodeType === 11 ? ((node as ShadowRoot).host as Node | null) : null);
  }
  return null;
}

/** A paused animation shows values above the style of an element, without writing into it. */
export function overlayStyle(element: Element) {
  const animation = element.animate([{ opacity: '1' }], { duration: 1, fill: 'both' });
  animation.pause();
  return {
    set(values: Record<string, string>) {
      (animation.effect as KeyframeEffect).setKeyframes([values, values]);
    },
    release: () => animation.cancel(),
  };
}

const short = (value: number) => Math.round(value * 100) / 100;

/**
 * Shows a root on its way out of the box of its anchor. One layer under the root carries the body,
 * whose outline melts both together, and the content of the root is cut to the same outline.
 */
export function openAnchorMorph(
  node: Element,
  anchor: HTMLElement,
  /** Shows the anchor less or not at all. It outlives the way while the panel is open. */
  theirs: ReturnType<typeof overlayStyle>,
  open: boolean
) {
  const root = node as HTMLElement;
  const document = root.ownerDocument;
  const win = document.defaultView!;
  const morph = createAnchorMorph();
  morph.settle(!open);
  morph.turn(open);

  const css = win.getComputedStyle(root);
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.dataset.puiMorph = '';
  Object.assign(layer.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    margin: '0',
    pointerEvents: 'none',
    zIndex: css.zIndex,
  });
  root.before(layer);
  const zero = layer.getBoundingClientRect();
  // The layer and the root share their parent, so one factor leads from the screen to both.
  const seen = root.getBoundingClientRect();
  const zoom = seen.width / root.offsetWidth || 1;
  const place = (box: DOMRect, radius: number): Box => ({
    x: (box.x - zero.x) / zoom,
    y: (box.y - zero.y) / zoom,
    width: box.width / zoom,
    height: box.height / zoom,
    radius: Math.min(radius, box.width / zoom / 2, box.height / zoom / 2),
  });
  const corner = (style: CSSStyleDeclaration) => {
    const shape = /^superellipse\(/.test(style.getPropertyValue('corner-top-left-shape'));
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    return { radius, shape };
  };
  const own = corner(css);
  const rest = place(seen, own.shape ? own.radius / CONTINUOUS : own.radius);
  const readAnchor = () => {
    const box = anchor.getBoundingClientRect();
    return place(box, corner(win.getComputedStyle(anchor)).radius);
  };
  let from = readAnchor();
  /** The layer moves with the root, so only the way between root and anchor can change. */
  const left = Math.floor(Math.min(rest.x, from.x) - ROOM);
  const top = Math.floor(Math.min(rest.y, from.y) - ROOM);
  const right = Math.max(rest.x + rest.width, from.x + from.width) + ROOM;
  const bottom = Math.max(rest.y + rest.height, from.y + from.height) + ROOM;
  const area = { x: left, y: top, width: Math.ceil(right - left), height: Math.ceil(bottom - top) };
  Object.assign(layer.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${area.width}px`,
    height: `${area.height}px`,
  });

  const mine = overlayStyle(root);
  // Whoever reads the scene behind the panel now must not find the control in it.
  theirs.set({ opacity: '0' });
  const painter = paints.get(root)?.({ root, rest, area }) ?? plainPaint(root, css);
  painter.element.style.cssText += ';position:absolute;inset:0;width:100%;height:100%';
  layer.append(painter.element);
  // The blur is inside the cut, so the edge of the drop stays sharp.
  const letters = copyLabel(anchor, (box) => {
    const { x, y, width, height } = place(box, 0);
    return { x: x - left, y: y - top, width, height };
  });
  const label = document.createElement('div');
  label.append(letters);
  label.style.cssText = 'position:absolute;inset:0';
  layer.append(label);

  function paint() {
    const shape = morph.shape(rest, from);
    const field = meltField(shape, area);
    painter.paint(field, shape);
    const middle = {
      x: shape.panel.x + shape.panel.width / 2,
      y: shape.panel.y + shape.panel.height / 2,
    };
    const bent = painter.bend?.(field, shape, {
      x: middle.x - (shape.scale * rest.width) / 2,
      y: middle.y - (shape.scale * rest.height) / 2,
    });
    const outline = meltOutline(field, middle);
    // The outline in px of the root at rest, which the scale then makes smaller.
    const cut = outline
      .map(
        ({ x, y }) =>
          `${short((x - middle.x) / shape.scale + rest.width / 2)}px ${short((y - middle.y) / shape.scale + rest.height / 2)}px`
      )
      .join(',');
    const share = Math.min(1, Math.max(0, morph.share));
    mine.set({
      translate: `${short(middle.x - rest.x - rest.width / 2)}px ${short(middle.y - rest.y - rest.height / 2)}px`,
      scale: String(shape.scale),
      transformOrigin: '50% 50%',
      opacity: String(short(shape.ink)),
      filter: bent ?? (shape.haze > 0.05 ? `blur(${short(shape.haze)}px)` : 'none'),
      clipPath: `polygon(${cut})`,
      backgroundColor: 'transparent',
      backgroundImage: 'none',
      boxShadow: 'none',
      borderColor: 'transparent',
    });
    const drop = Math.min(1, share / HANDOVER);
    layer.style.opacity = String(short(drop));
    theirs.set({ opacity: String(short(1 - drop)) });
    const kept = 1 - share / LABEL.share;
    label.style.display = kept > 0 ? '' : 'none';
    if (kept <= 0) return;
    label.style.opacity = String(short(kept));
    letters.style.filter = `blur(${short(LABEL.blur * share)}px)`;
    label.style.clipPath = `polygon(${outline
      .map(({ x, y }) => `${short(x - left)}px ${short(y - top)}px`)
      .join(',')})`;
  }
  paint();
  let done = false;
  return {
    turn: (next: boolean) => morph.turn(next),
    /** Moves on and draws. Says whether the way is at its end. */
    advance(spring: Spring, seconds: number): boolean {
      morph.advance(spring, seconds);
      from = readAnchor();
      if (morph.resting) return true;
      paint();
      return false;
    },
    release() {
      if (done) return;
      done = true;
      painter.release();
      layer.remove();
      mine.release();
    },
  };
}
export type AnchorMorphView = ReturnType<typeof openAnchorMorph>;

/** Radius of the box of a continuous corner against the radius that its outline has. */
const CONTINUOUS = 1.37;

/** The fill and shadow of the root in the melted outline, for a root without glass. */
function plainPaint(root: HTMLElement, css: CSSStyleDeclaration): MorphPainter {
  const element = root.ownerDocument.createElement('div');
  const fill = root.ownerDocument.createElement('div');
  fill.style.cssText = 'position:absolute;inset:0';
  fill.style.backgroundColor = css.backgroundColor;
  element.style.filter = 'drop-shadow(0 8px 20px rgb(0 0 0 / 0.12))';
  element.append(fill);
  return {
    element,
    paint(field, { panel }) {
      const middle = { x: panel.x + panel.width / 2, y: panel.y + panel.height / 2 };
      const points = meltOutline(field, middle);
      fill.style.clipPath = `polygon(${points
        .map(({ x, y }) => `${short(x - field.x)}px ${short(y - field.y)}px`)
        .join(',')})`;
    },
    release() {},
  };
}
