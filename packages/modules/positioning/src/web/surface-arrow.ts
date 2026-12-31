import { webFolds } from '@proto.ui/module-base';
import type { OverlayPlacement } from './anchored-position';

export interface ArrowOptions {
  arrowWidth?: number;
  arrowHeight?: number;
  /** The radius of the tip. The way from the edge into the sides has twice of it. */
  arrowRadius?: number;
  /** The least distance from the arrow to the ends of the edge, such as the corner radius. */
  arrowPadding?: number;
}

/** An arrow beside its surface. Lengths are CSS px of the surface at rest. */
export type SurfaceArrow = Readonly<{
  /** The edge of the surface that it stands on, which is the one towards the anchor. */
  edge: 'top' | 'right' | 'bottom' | 'left';
  /** Its middle, from the left or upper end of that edge. */
  at: number;
  width: number;
  height: number;
  radius: number;
}>;

/** The edge of the surface towards its anchor, and where that edge starts. */
const EDGE = {
  bottom: ['top', 'left'],
  top: ['bottom', 'left'],
  right: ['left', 'top'],
  left: ['right', 'top'],
} as const;

/**
 * The outline of an arrow, from its middle along the edge and out from it. The sides lean by `sin`
 * and `cos`; a circle at `tip` rounds the end and one at `foot` leads from the edge into a side.
 */
export function arrowCurve({
  width,
  height,
  radius,
}: Pick<SurfaceArrow, 'width' | 'height' | 'radius'>) {
  const half = width / 2;
  const round = Math.max(0, Math.min(radius, height / 2, half / 2));
  const tip = height - round;
  // Apple's arrows lead into the edge about half as sharply as they end.
  const toe = 2 * round;
  const lean = Math.atan2(tip, half) + Math.asin(round / Math.hypot(tip, half));
  return {
    half,
    round,
    toe,
    tip,
    sin: Math.sin(lean),
    cos: Math.cos(lean),
    foot: half + toe * Math.tan(lean / 2),
  };
}

export type ArrowPoints = (readonly [number, number])[];
/** Half of the outline, from the foot to the tip, moved `inset` into the surface, or out of it below 0. */
export function arrowOutline(curve: ReturnType<typeof arrowCurve>, inset: number): ArrowPoints {
  const { half, round, toe, tip, sin, cos, foot } = curve;
  const arc = (x: number, y: number, radius: number, from: number, to: number): ArrowPoints => {
    const steps = radius ? 8 : 0;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const angle = from + ((to - from) * i) / (steps || 1);
      return [x + radius * Math.sin(angle), y + radius * Math.cos(angle)] as const;
    });
  };
  const lean = Math.atan2(sin, cos);
  return [
    ...arc(foot, toe, -(toe + inset), 0, lean),
    // Too thick a border leaves no round end inside.
    ...(round > inset
      ? arc(0, tip, round - inset, lean, 0)
      : ([[0, (half * sin - inset) / cos]] as const)),
  ];
}

type Entry = {
  arrow: SurfaceArrow | null;
  parts: HTMLElement[];
  drawn: string;
  /** Who draws the outline of the surface with its arrow, and whether it does. */
  painter?: { changed(): void; paints: boolean };
  strip?: readonly [edge: SurfaceArrow['edge'], room: number];
};
const surfaces = new WeakMap<HTMLElement, Entry>();
const drawnParts = new WeakSet<Node>();

/** Whether this is a part of an arrow that is drawn here. It is no content of the surface. */
export const isSurfaceArrow = (node: Node): boolean => drawnParts.has(node);
const entryOf = (root: HTMLElement): Entry => {
  let entry = surfaces.get(root);
  if (!entry) surfaces.set(root, (entry = { arrow: null, parts: [], drawn: '' }));
  return entry;
};

/**
 * What a painter adds to the box of a surface for its arrow. The box of the surface itself is that
 * much smaller, and its place is that of this smaller box.
 */
export function arrowRoom(root: HTMLElement): { width: number; height: number } {
  const [edge, room] = surfaces.get(root)?.strip ?? ['top', 0];
  return edge === 'top' || edge === 'bottom'
    ? { width: 0, height: room }
    : { width: room, height: 0 };
}

/** What the box is larger than the surface: the room of its arrow, less what a motion hides of it. */
export function surfaceRest(root: HTMLElement): { width: number; height: number } {
  const { width, height } = arrowRoom(root);
  return { width, height: height - (webFolds.get(root) ?? 0) };
}

/**
 * Lets someone else draw the surface and its arrow as one outline, as glass has to. While it `paints`,
 * the border box of the surface reaches to the tip: a clear border holds the arrow, and a margin of
 * the same size keeps the surface where it was.
 */
export function paintArrow(root: HTMLElement, changed: () => void) {
  const entry = entryOf(root);
  const painter: NonNullable<Entry['painter']> = (entry.painter = { changed, paints: false });
  show(root, entry);
  return {
    /** The arrow beside the anchor now, whoever draws it. */
    get arrow() {
      return entry.painter === painter ? entry.arrow : null;
    },
    get paints() {
      return entry.painter === painter && painter.paints;
    },
    set paints(value: boolean) {
      if (entry.painter !== painter || painter.paints === value) return;
      painter.paints = value;
      show(root, entry);
    },
    release() {
      if (entry.painter !== painter) return;
      delete entry.painter;
      show(root, entry);
    },
  };
}

/**
 * Gives a surface its arrow beside its anchor, whose middle is at `at` along the edge of length
 * `edge`. It inherits its colours, so they follow those of the surface at every moment.
 */
export function drawArrow(
  root: HTMLElement,
  side: OverlayPlacement,
  at: number,
  edge: number,
  {
    arrowWidth: width = 0,
    arrowHeight: height = 0,
    arrowRadius: radius = 0,
    arrowPadding: padding = 0,
  }: ArrowOptions
): void {
  let arrow: SurfaceArrow | null = null;
  if (width > 0 && height > 0) {
    const reach = arrowCurve({ width, height, radius }).foot + Math.max(0, padding);
    if (at >= reach && at <= edge - reach)
      arrow = { edge: EDGE[side][0], at, width, height, radius };
  }
  if (!arrow && !surfaces.has(root)) return;
  const entry = entryOf(root);
  const before = entry.arrow;
  entry.arrow = arrow;
  show(root, entry);
  if (JSON.stringify(before) !== JSON.stringify(arrow)) entry.painter?.changed();
}

function show(root: HTMLElement, entry: Entry): void {
  const { arrow, painter } = entry;
  const strip = arrow && painter?.paints ? ([arrow.edge, arrow.height] as const) : undefined;
  if (strip?.join() !== entry.strip?.join()) {
    if (entry.strip) {
      const [edge] = entry.strip;
      for (const name of [`border-${edge}`, `margin-${edge}`, '--proto-ui-arrow-room-x'])
        root.style.removeProperty(name);
    }
    if (strip) {
      const [edge, room] = strip;
      root.style.setProperty(`border-${edge}`, `${room}px solid transparent`);
      root.style.setProperty(`margin-${edge}`, `${-room}px`);
      // A width that the author has set holds the border too.
      if (edge === 'left' || edge === 'right')
        root.style.setProperty('--proto-ui-arrow-room-x', `${room}px`);
    }
    entry.strip = strip;
  }
  if (arrow && !strip) return drawFlat(root, entry, arrow);
  entry.parts.forEach((part) => part.remove());
  entry.parts = [];
  entry.drawn = '';
}

function drawFlat(root: HTMLElement, entry: Entry, arrow: SurfaceArrow): void {
  const { edge: near, at } = arrow;
  const along = near === 'top' || near === 'bottom' ? 'left' : 'top';
  const doc = root.ownerDocument;
  const style = doc.defaultView?.getComputedStyle(root);
  const widthOf = (name: string) =>
    Number.parseFloat(style?.getPropertyValue(`border-${name}-width`) ?? '') || 0;
  const [border, start] = [widthOf(near), widthOf(along)];
  const drawn = [...Object.values(arrow), border, start].join();
  // In a slot it would inherit from what is around the slot and not from the surface.
  const holder = root.shadowRoot ?? root;
  if (entry.drawn === drawn && entry.parts.every((part) => part.parentNode === holder)) return;
  entry.parts.forEach((part) => part.remove());

  // Its box reaches over the border to the content, `depth` long.
  const depth = arrow.height + border;
  const curve = arrowCurve(arrow);
  const polygon = (points: ArrowPoints) =>
    `polygon(${points
      .map(([u, v]) => {
        const across = near === 'top' || near === 'left' ? arrow.height - v : v + border;
        const place = curve.foot + u;
        return (near === 'top' || near === 'bottom' ? [place, across] : [across, place])
          .map((value) => `${Math.round(value * 1000) / 1000}px`)
          .join(' ');
      })
      .join(',')})`;
  const mirrored = (points: ArrowPoints): ArrowPoints => [
    ...points,
    ...points.map(([u, v]) => [-u, v] as const).reverse(),
  ];
  const [length, breadth] =
    near === 'top' || near === 'bottom' ? ['width', 'height'] : ['height', 'width'];
  const part = (css: string, points: ArrowPoints) => {
    const element = doc.createElement('span');
    element.dataset.puiArrow = '';
    element.setAttribute('aria-hidden', 'true');
    element.style.cssText =
      `position:absolute;box-sizing:content-box;margin:0;padding:0;pointer-events:none;` +
      `${near}:${-depth}px;${along}:${at - start - curve.foot}px;${length}:${2 * curve.foot}px;` +
      `clip-path:${polygon(points)};${css}`;
    drawnParts.add(element);
    holder.append(element);
    return element;
  };
  const inside = mirrored(arrowOutline(curve, border));
  entry.parts = [part(`${breadth}:${depth}px;border:0;background:inherit;`, inside)];
  if (border)
    entry.parts.push(
      // Only a border can inherit the colour of a border.
      part(
        `${breadth}:0;border:0 solid;border-${near}-width:${depth}px;border-${near}-color:inherit;`,
        [...mirrored(arrowOutline(curve, 0)), ...inside.reverse()]
      )
    );
  entry.drawn = drawn;
}
