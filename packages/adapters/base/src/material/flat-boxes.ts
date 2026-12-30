import { RootMotion, shownTouchLight } from '@proto.ui/module-feedback/web';
import { isBentLabel } from './lens-labels';
import { readPaintedGlass, type PaintedGlass } from './painted-glass';

type Corner = Readonly<{ x: number; y: number }>;
type Shape = Readonly<{ x: number; y: number; width: number; height: number; corners: Corner[] }>;
type Area = Readonly<{ left: number; top: number; right: number; bottom: number }>;
type Scale = readonly [number, number];
type Gradient = Readonly<{
  x: number;
  y: number;
  stops: ReadonlyArray<Readonly<{ at: number; color: string }>>;
}>;
/** One solid colour, simple gradient or finished picture of glass in one rounded shape, in pixels of the viewport, cut by its ancestors. */
export type FlatBox = Readonly<{
  shape: Shape;
  /** A border leaves this shape open. */
  hole?: Shape;
  /** The shape is the caster of a soft shadow, which paints only outside the hole. */
  shadow?: Readonly<{ x: number; y: number; blur: number }>;
  /** Replaces the colour: where it runs to, as a vector, and its colours along the way. */
  gradient?: Gradient;
  /** Replaces the colour: a round light, with its colours from the middle outwards. */
  light?: Readonly<{ x: number; y: number; radius: number; stops: Gradient['stops'] }>;
  /** Replaces the colour once it is decoded. */
  glass?: PaintedGlass;
  color: string;
  opacity: number;
  clips: readonly Shape[];
}>;

const REPLACED =
  /^(img|canvas|video|svg|picture|iframe|object|embed|input|textarea|select|progress|meter)$/i;
const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;
const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'] as const;
const set = (value: string | undefined, none = 'none') => !!value && value !== none;

export const composedParent = (element: Element): Element | null => {
  if (element.assignedSlot) return element.assignedSlot;
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof element.ownerDocument.defaultView!.ShadowRoot ? root.host : null;
};

export const overlaps = (a: Area, b: Area) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const grown = ({ left, top, right, bottom }: Area, by: number): Area => ({
  left: left - by,
  top: top - by,
  right: right + by,
  bottom: bottom + by,
});

/** The part of the area that is not cut away by any ancestor clip, or nothing when all is cut. */
function clipped({ left, top, right, bottom }: Area, cuts: readonly Shape[]): Area | null {
  for (const cut of cuts) {
    left = Math.max(left, cut.x);
    top = Math.max(top, cut.y);
    right = Math.min(right, cut.x + cut.width);
    bottom = Math.min(bottom, cut.y + cut.height);
    if (left >= right || top >= bottom) return null;
  }
  return { left, top, right, bottom };
}

/** The alpha of a computed colour. */
export function alphaOf(color: string): number {
  if (!color || color === 'transparent') return 0;
  const alpha =
    /^rgba\([^/]*,\s*([\d.e-]+)\)$/.exec(color)?.[1] ?? /\/\s*([\d.e-]+%?)\s*\)$/.exec(color)?.[1];
  if (!alpha) return 1;
  return alpha.endsWith('%') ? parseFloat(alpha) / 100 : parseFloat(alpha);
}

/** The shadows of an element that paint anything, from the lowest to the highest. */
function shadows(css: CSSStyleDeclaration) {
  return (set(css.boxShadow) ? css.boxShadow : '')
    .split(/,(?![^(]*\))/)
    .map((text) => {
      const color = /[a-z-]+\([^)]*\)|#[\da-f]+/i.exec(text)?.[0] ?? '';
      const [x = 0, y = 0, blur = 0, spread = 0] = text
        .replace(color, '')
        .split(/\s+/)
        .filter((part) => /^-?[\d.]/.test(part))
        .map(parseFloat);
      return { color, x, y, blur, spread, inset: /\binset\b/.test(text) };
    })
    .filter(({ color }) => alphaOf(color) > 0)
    .reverse();
}
/** How far the shadows of an element paint outside its box. */
const shadowReach = (css: CSSStyleDeclaration) =>
  Math.max(
    0,
    ...shadows(css).map(
      ({ x, y, blur, spread }) => Math.max(Math.abs(x), Math.abs(y)) + blur + spread
    )
  );
const widen = ({ x, y, width, height, corners }: Shape, by: number): Shape => ({
  x: x - by,
  y: y - by,
  width: Math.max(0, width + 2 * by),
  height: Math.max(0, height + 2 * by),
  // A sharp corner stays sharp.
  corners: corners.map((corner) => ({
    x: corner.x && Math.max(0, corner.x + by),
    y: corner.y && Math.max(0, corner.y + by),
  })),
});

/** The outer shape of an element, and the shape inside its border. */
function shapes(css: CSSStyleDeclaration, box: DOMRect, scale: Scale) {
  const widths = SIDES.map(
    (side, i) => (parseFloat(css[`border${side}Width`]) || 0) * scale[i % 2 ? 0 : 1]
  ) as [number, number, number, number];
  const length = (value: string, extent: number, factor: number) =>
    value.endsWith('%') ? (parseFloat(value) / 100) * extent : (parseFloat(value) || 0) * factor;
  const corners = CORNERS.map((corner) => {
    const [x, y = x] = (css[`border${corner}Radius`] || '0').split(/\s+/) as [string, string?];
    return { x: length(x, box.width, scale[0]), y: length(y!, box.height, scale[1]) };
  });
  const [tl, tr, br, bl] = corners as [Corner, Corner, Corner, Corner];
  // Corners that do not fit on a side shrink together.
  const fit = Math.min(
    1,
    ...[
      [box.width, tl.x + tr.x],
      [box.width, bl.x + br.x],
      [box.height, tl.y + bl.y],
      [box.height, tr.y + br.y],
    ].map(([extent, sum]) => (sum! > 0 ? extent! / sum! : 1))
  );
  const [top, right, bottom, left] = widths;
  const outer: Shape = {
    x: box.left,
    y: box.top,
    width: box.width,
    height: box.height,
    corners: corners.map(({ x, y }) => ({ x: x * fit, y: y * fit })),
  };
  const inner: Shape = {
    x: box.left + left,
    y: box.top + top,
    width: Math.max(0, box.width - left - right),
    height: Math.max(0, box.height - top - bottom),
    corners: outer.corners.map(({ x, y }, i) => ({
      x: Math.max(0, x - (i === 0 || i === 3 ? left : right)),
      y: Math.max(0, y - (i < 2 ? top : bottom)),
    })),
  };
  return { outer, inner, widths };
}

const topLevel = (list: string) => list.split(/,(?![^(]*\))/).map((item) => item.trim());
/** A single linear gradient of colours at shares of its way over a box of this size. */
function linearGradient(css: CSSStyleDeclaration, width: number, height: number): Gradient | null {
  const text = /^linear-gradient\((.*)\)$/.exec(css.backgroundImage)?.[1];
  if (!text || set(css.backgroundSize, 'auto') || set(css.backgroundAttachment, 'scroll'))
    return null;
  const items = topLevel(text);
  const head = /^(to |-?[\d.]+deg|in )/.test(items[0]!) ? items.shift()! : '';
  const space = /\bin ([a-z0-9-]+)/.exec(head)?.[1] ?? 'srgb';
  const to = (side: string) => (/^to /.test(head) && head.includes(side) ? 1 : 0);
  let [x, y] = [to('right') - to('left'), to('bottom') - to('top')];
  // Towards a corner, the middle colour runs through the two other corners.
  if (x && y) [x, y] = [x * height, y * width];
  if (!x && !y) {
    const angle = ((parseFloat(/-?[\d.]+(?=deg)/.exec(head)?.[0] ?? '180') || 0) * Math.PI) / 180;
    [x, y] = [Math.sin(angle), -Math.cos(angle)];
  }
  const long = Math.hypot(x, y);
  [x, y] = [x / long, y / long];
  const length = Math.abs(width * x) + Math.abs(height * y);
  const given = items.map((item, i) => {
    const [, color, at] = /^(.*?)(?:\s+(-?[\d.]+)%)?$/.exec(item)!;
    return { color: color!, at: at === undefined ? i / (items.length - 1) : parseFloat(at) / 100 };
  });
  if (given.length < 2 || given.some(({ color }) => !/^([a-z]+\([^()]*\)|[a-z]+)$/.test(color)))
    return null;
  // The browser mixes in the colour space that is asked for, with the colours weighted by alpha.
  const stops = given.flatMap((from, i) => {
    const next = given[i + 1];
    if (!next) return [from];
    return Array.from({ length: 8 }, (_, step) => ({
      at: from.at + ((next.at - from.at) * step) / 8,
      color: step
        ? `color-mix(in ${space}, ${from.color}, ${next.color} ${(step / 8) * 100}%)`
        : from.color,
    }));
  });
  return { x: x * length, y: y * length, stops: stops.filter(({ at }) => at >= 0 && at <= 1) };
}

/**
 * What an element paints itself, or nothing when that is more than flat colours. The background of
 * a part that is glass is the picture of it.
 */
function flatPaint(
  css: CSSStyleDeclaration,
  box: DOMRect,
  scale: Scale,
  glass: PaintedGlass | null = null
) {
  const { outer, inner, widths } = shapes(css, box, scale);
  const cast = shadows(css);
  const lines = SIDES.filter(
    (side, i) => widths[i]! > 0 && !['none', 'hidden', ''].includes(css[`border${side}Style`])
  );
  const seen = lines.filter((side) => alphaOf(css[`border${side}Color`]) > 0);
  const border = seen.length ? css[`border${seen[0]!}Color`] : null;
  const clip = css.backgroundClip || 'border-box';
  const fills = !glass && alphaOf(css.backgroundColor) > 0;
  const pictured = !glass && set(css.backgroundImage);
  const gradient =
    pictured && !lines.length && clip === 'border-box'
      ? linearGradient(css, box.width, box.height)
      : null;
  if (
    (pictured && !gradient) ||
    set(css.borderImageSource) ||
    cast.some(({ inset }) => inset) ||
    (fills && !['border-box', 'padding-box'].includes(clip)) ||
    // One line of one colour all around; sides that differ meet in a mitre.
    (seen.length > 0 && seen.length < lines.length) ||
    seen.some(
      (side) => css[`border${side}Style`] !== 'solid' || css[`border${side}Color`] !== border
    )
  )
    return null;
  return [
    ...cast.map(({ x, y, blur, spread, color }) => ({
      shape: widen(outer, spread * scale[0]),
      hole: outer,
      shadow: { x: x * scale[0], y: y * scale[1], blur: blur * scale[0] },
      color,
    })),
    ...(fills
      ? [{ shape: clip === 'border-box' ? outer : inner, color: css.backgroundColor }]
      : []),
    ...(glass ? [{ shape: outer, glass, color: glass.color }] : []),
    ...(gradient ? [{ shape: outer, gradient, color: '' }] : []),
    ...(border ? [{ shape: outer, hole: inner, color: border }] : []),
  ];
}

/** The light of a finger on the element. It lies over the fill and under everything in the element. */
function lightOf(element: Element, css: CSSStyleDeclaration, box: DOMRect, scale: Scale) {
  const light = shownTouchLight(element as HTMLElement);
  if (!light) return [];
  const { inner } = shapes(css, box, scale);
  const { x, y, radius, stops, fill } = light;
  const spot = { x: inner.x + x * scale[0], y: inner.y + y * scale[1], radius: radius * scale[0] };
  return [
    ...(fill ? [{ shape: widen(inner, -scale[0]), color: fill }] : []),
    { shape: inner, light: { ...spot, stops }, color: '' },
  ];
}

/** Whether a line of the text that stands directly in the element lies in the area. */
function hasTextIn(
  element: Element,
  area: Area,
  project: (line: DOMRect) => Area | null = (line) => line
): boolean {
  return Array.from(element.childNodes).some((node) => {
    if (node.nodeType !== 3 || !node.textContent!.trim()) return false;
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(node);
    return Array.from(range.getClientRects()).some((line) => {
      const visible = project(line);
      return !!visible && overlaps(visible, area);
    });
  });
}

/**
 * The glass is a picture inside its host, so a plain blur of the host blurs both alike. It makes a
 * layer, but changes neither the place nor what lies behind.
 */
export const isBlurred = (css: { filter?: string }): boolean =>
  /^blur\([\d.]+px\)$/.test(css.filter ?? '');

/** What makes a layer besides position, level, opacity, scale and place, with its initial value. */
const ORDER_EFFECTS = [
  ['filter', 'none'],
  ['backdropFilter', 'none'],
  ['mixBlendMode', 'normal'],
  ['clipPath', 'none'],
  ['maskImage', 'none'],
  ['rotate', 'none'],
  ['perspective', 'none'],
  ['offsetPath', 'none'],
  ['transformStyle', 'flat'],
  ['contain', 'none'],
  ['containerType', 'normal'],
  ['contentVisibility', 'visible'],
  ['viewTransitionName', 'none'],
] as const;
const TOP_LAYER = [':popover-open', ':modal', ':fullscreen'];
const matches = (element: Element, state: string) => {
  try {
    return element.matches(state);
  } catch {
    // A browser without the state has no such layer.
    return false;
  }
};

/** A part that is glass, or that asks for it and shows its fallback now. */
const isGlass = ({ dataset }: HTMLElement) =>
  dataset?.materialQuality === 'self-optical' || !!dataset?.materialIntent;

export type OverGlassPolicy = boolean | Readonly<{ ancestor?: boolean; siblings?: number }>;

/**
 * Collects the flat boxes between a root and the glass. The root is the scene, or a box that covers
 * the glass and is added as its first ancestor.
 */
export function createFlatBoxes(
  host: HTMLElement,
  root: Element,
  /** The scale of one element, or nothing when it is turned or has an effect. */
  scaleOf: (css: CSSStyleDeclaration) => Scale | null,
  /** The picture of the scene, which hides what is painted before it. */
  scene: Element | null,
  /** Whether other glass may lie under this one: boolean (`true` = at most one glass anywhere
   * below, e.g. lens), or `{ siblings: N }` for up to N strictly lower-z-index sibling cards in
   * the same container (e.g. a collapsed notification deck). */
  overGlass: OverGlassPolicy
) {
  const win = host.ownerDocument.defaultView!;
  const styles = new Map<Element, CSSStyleDeclaration>();
  const style = (element: Element) => {
    let css = styles.get(element);
    if (!css) styles.set(element, (css = win.getComputedStyle(element)));
    return css;
  };
  /** From the element up to the root, without the root. */
  const chain = (element: Element) => {
    const nodes: Element[] = [];
    for (let node: Element | null = element; node && node !== root; node = node.parentElement)
      nodes.push(node);
    return nodes;
  };
  const scales = new Map<Element, Scale | null>();
  function scale(element: Element): Scale | null {
    if (!scales.has(element)) {
      const own = scaleOf(style(element));
      // 几何与投影都使用视口坐标，场景之上的祖先缩放也参与换算。
      const parent = composedParent(element);
      const outer: Scale | null = parent ? scale(parent) : [1, 1];
      scales.set(element, own && outer && [own[0] * outer[0], own[1] * outer[1]]);
    }
    return scales.get(element)!;
  }

  /** The stacking contexts and positioned boxes that hold the element, from the outside. */
  const layered = new Map<Element, Array<{ level: number; node: Element }>>();
  function layers(element: Element) {
    const known = layered.get(element);
    if (known) return known;
    const key: Array<{ level: number; node: Element }> = [];
    layered.set(element, key);
    let context = 0;
    for (const node of chain(element).reverse()) {
      const css = style(node);
      const moved = set(css.position, 'static');
      const item = /flex|grid/.test(node.parentElement ? style(node.parentElement).display : '');
      const level = (moved || item) && set(css.zIndex, 'auto') ? Number(css.zIndex) : null;
      const closed =
        level !== null ||
        Number(css.opacity || '1') < 1 ||
        css.isolation === 'isolate' ||
        isBlurred(css) ||
        ['fixed', 'sticky'].includes(css.position) ||
        [css.transform, css.scale, css.translate].some((value) => set(value)) ||
        /transform|opacity|scale|translate/.test(css.willChange || '');
      if (!closed && !moved) continue;
      key.length = context;
      key.push({ level: level ?? 0, node });
      if (closed) context = key.length;
    }
    return key;
  }
  const inOrder = (a: Element, b: Element) => (a.compareDocumentPosition(b) & 4 ? -1 : 1);
  /** Negative when `a` is painted before `b`. */
  function compare(a: Element, b: Element): number {
    const [x, y] = [layers(a), layers(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const [one, other] = [x[i], y[i]];
      if (one && other) {
        if (one.node === other.node) continue;
        return one.level - other.level || inOrder(one.node, other.node);
      }
      // A negative level lies below what stands in its context, but above the context's own fill.
      const [deep, flat, shorter, sign] = one ? [one, b, y, 1] : [other!, a, x, -1];
      return deep.level < 0 && shorter.at(-1)?.node !== flat ? -sign : sign;
    }
    return inOrder(a, b);
  }

  /** Whether the way from the shared ancestor down may hold a layer that `layers` does not know. */
  const unclear = (nodes: Element[]) =>
    nodes.some((node) => {
      const css = style(node) as unknown as Record<string, string | undefined>;
      return (
        !!node.shadowRoot ||
        ORDER_EFFECTS.some(
          ([key, initial]) =>
            set(css[key], initial) && !(key === 'filter' && (isBentLabel(node) || isBlurred(css)))
        ) ||
        /matrix3d/.test(css.transform ?? '') ||
        TOP_LAYER.some((state) => matches(node, state))
      );
    });
  /**
   * Whether the element is certainly painted after the glass. Only a layer proves it: inside one
   * layer, blocks, floats and lines are painted in turns, whatever their order in the document.
   */
  function isOver(element: Element): boolean {
    if (compare(element, host) <= 0) return false;
    const [mine, own] = [layers(element), layers(host)];
    if (mine.length === own.length && mine.every(({ node }, i) => node === own[i]!.node))
      return false;
    const glass = chain(host);
    return (
      glass.at(-1)?.parentElement === root &&
      !unclear(chain(element).filter((node) => !node.contains(host))) &&
      !unclear(glass.filter((node) => !node.contains(element)))
    );
  }

  /** The insides of the ancestors that hide what sticks out of them. */
  function clips(element: Element, within?: Element): Shape[] {
    const found: Shape[] = [];
    let { position } = style(element);
    for (const node of chain(element).slice(1)) {
      if (within && !within.contains(node)) break;
      const css = style(node);
      const holds = set(css.transform) || (position !== 'fixed' && set(css.position, 'static'));
      // Only from its containing block on is an absolute or fixed box cut.
      if ((position === 'absolute' || position === 'fixed') && !holds) continue;
      ({ position } = css);
      if ([css.overflowX, css.overflowY].some((value) => set(value, 'visible')))
        found.push(shapes(css, node.getBoundingClientRect(), scale(node) ?? [1, 1]).inner);
    }
    return found;
  }

  // 只撤销触点造成的位移和拉伸，保留布局变化。图标等子元素也按所属控件的原点还原，
  // 逐个判断，避免跳过本来就溢出控件、遮住另一块玻璃的内容。
  function restorePull(owner: Element, box: Area) {
    const css = style(owner);
    if (set(css.transform)) return null;
    const own = scaleOf(css);
    const parent = composedParent(owner);
    const outer: Scale | null = parent ? scale(parent) : [1, 1];
    if (!own || !outer) return null;
    const shifts = set(css.translate) ? css.translate.split(/\s+/) : [];
    if (shifts.length > 2 || shifts.some((value) => !value.endsWith('px'))) return null;
    const [dx = 0, dy = 0] = shifts.map(parseFloat);
    const [ox, oy] = css.transformOrigin.split(/\s+/).map(parseFloat);
    if (ox === undefined || oy === undefined || ![dx, dy, ox, oy].every(Number.isFinite))
      return null;
    const x = (value: number) =>
      box.left + (value - box.left) / own[0] - (dx + ox * (1 - own[0])) * outer[0];
    const y = (value: number) =>
      box.top + (value - box.top) / own[1] - (dy + oy * (1 - own[1])) * outer[1];
    return (raw: Area) => ({
      left: x(raw.left),
      top: y(raw.top),
      right: x(raw.right),
      bottom: y(raw.bottom),
    });
  }
  let hostRest: Area | null | undefined;
  // 只有形变才使两个盒相交时，仍须单独判断可能溢出盒子的直接文本。
  // 返回 undefined 表示继续常规绘制检查，false 表示静置时已有文字遮挡。
  function pulledBeside(
    peer: Element,
    raw: DOMRect,
    cuts: readonly Shape[],
    target: Area
  ): boolean | undefined {
    if (overGlass === true) return;
    let owner: Element | null = peer;
    while (owner && owner !== root && !RootMotion.isPulled(owner)) owner = owner.parentElement;
    if (owner === root || owner?.contains(host)) owner = null;
    if (!owner && !RootMotion.isPulled(host)) return;
    if (hostRest === undefined)
      hostRest = RootMotion.isPulled(host) ? (restorePull(host, target)?.(target) ?? null) : target;
    if (!hostRest) return;
    const restore = owner
      ? restorePull(owner, owner === peer ? raw : owner.getBoundingClientRect())
      : (box: Area) => box;
    if (!restore) return;
    // 控件内部的裁剪随控件一起移动，先裁剪再逆变换。外部裁剪留在视口坐标中。
    const moving = owner && cuts.length ? clips(peer, owner) : [];
    const fixed = moving.length ? cuts.slice(moving.length) : cuts;
    const atRest = (box: Area) => {
      const local = clipped(box, moving);
      return local && clipped(restore(local), fixed);
    };
    const visible = atRest(raw);
    if (visible && overlaps(hostRest, grown(visible, -1 / 64))) return;
    return !textOverlaps(peer, raw, hostRest, atRest);
  }

  // Range 包含被自身 overflow 隐藏的行框，先按各轴裁到内容可见区。
  function textOverlaps(
    peer: Element,
    raw: DOMRect,
    target: Area,
    project: (line: Area) => Area | null
  ) {
    const css = style(peer);
    const clipX = set(css.overflowX, 'visible');
    const clipY = set(css.overflowY, 'visible');
    if (!clipX && !clipY) return hasTextIn(peer, target, project);
    let box: Shape | undefined;
    return hasTextIn(peer, target, (line) => {
      box ??= shapes(css, raw, scale(peer) ?? [1, 1]).inner;
      const left = clipX ? Math.max(line.left, box.x) : line.left;
      const right = clipX ? Math.min(line.right, box.x + box.width) : line.right;
      const top = clipY ? Math.max(line.top, box.y) : line.top;
      const bottom = clipY ? Math.min(line.bottom, box.y + box.height) : line.bottom;
      return left < right && top < bottom ? project({ left, right, top, bottom }) : null;
    });
  }

  const allowAncestorGlass =
    overGlass === true || (typeof overGlass === 'object' && !!overGlass.ancestor);
  const maxSiblingGlass =
    overGlass === true
      ? 1
      : typeof overGlass === 'object'
        ? Math.max(0, overGlass.siblings ?? 0)
        : 0;
  const zOf = (element: Element): number | null => {
    const css = style(element);
    const moved = set(css.position, 'static');
    const item = /flex|grid/.test(
      element.parentElement ? style(element.parentElement).display : ''
    );
    if (!(moved || item) || !set(css.zIndex, 'auto')) return null;
    const n = Number(css.zIndex);
    return Number.isFinite(n) ? n : null;
  };
  const hostZ = zOf(host);
  const lowers: Element[] = [];
  /** What the element paints, if it is flat or an admitted lower glass. */
  function paintOf(element: Element, box: DOMRect, fromAncestor: boolean) {
    const factor = scale(element);
    if (!factor) return null;
    const lit = (paint: ReturnType<typeof flatPaint>) =>
      paint && [...paint, ...lightOf(element, style(element), box, factor)];
    if (!isGlass(element as HTMLElement)) return lit(flatPaint(style(element), box, factor));
    if (fromAncestor) {
      if (!allowAncestorGlass) return null;
      if (overGlass === true && lowers.length > 0 && !lowers.includes(element)) return null;
    } else if (overGlass === true) {
      if (lowers.length > 0 && !lowers.includes(element)) return null;
    } else if (typeof overGlass === 'object' && maxSiblingGlass > 0) {
      // Only strictly lower z-layered siblings in the same container (e.g. a stacked deck).
      const elZ = zOf(element);
      if (
        element.parentElement !== host.parentElement ||
        hostZ === null ||
        elZ === null ||
        elZ >= hostZ
      )
        return null;
      if (!lowers.includes(element) && lowers.length >= maxSiblingGlass) return null;
    } else {
      return null;
    }
    // Glass that fell back to its opaque fill is a flat box.
    const glass = readPaintedGlass(element);
    const shows = (element as HTMLElement).dataset.materialQuality === 'self-optical';
    const paint = shows && !glass ? null : flatPaint(style(element), box, factor, glass);
    if (paint && !lowers.includes(element)) lowers.push(element);
    return lit(paint);
  }

  const found: Array<{ element: Element; boxes: FlatBox[] }> = [];
  return {
    /** Adds an ancestor of the glass. Says no when it paints more than flat colours. */
    addAncestor(element: Element, target: Area): boolean {
      const paint = paintOf(element, element.getBoundingClientRect(), true);
      if (!paint || hasTextIn(element, target)) return false;
      if (paint.length) {
        const cuts = clips(element);
        found.push({ element, boxes: paint.map((box) => ({ ...box, opacity: 1, clips: cuts })) });
      }
      return true;
    },
    /**
     * Adds an element that does not hold the glass. Says no when it lies under the glass and is
     * more than a flat box. Beside the glass, only flat boxes count.
     */
    addBeside(element: Element, target: Area, area: Area): boolean {
      const raw = element.getBoundingClientRect();
      const cuts = clips(element);
      // A box cut away by an ancestor paints nothing where it is laid out.
      const box = clipped(raw, cuts);
      const under = !!box && overlaps(target, box);
      // 边框和阴影都没碰到玻璃时，越界文字仍可能落在玻璃下面。
      const textOnly = !under && textOverlaps(element, raw, target, (line) => clipped(line, cuts));
      const css = style(element);
      if (!under && !textOnly) {
        if (!box) return true;
        const by = shadowReach(css);
        const reach = by ? by * Math.max(...(scale(element) ?? [1, 1])) : 0;
        const shadow = clipped(grown(box, reach), cuts);
        if (!shadow || !overlaps(area, shadow)) return true;
      }
      // What is painted over the glass, such as a label on it, is not behind it.
      if (isOver(element)) return true;
      const beside = under || textOnly ? pulledBeside(element, raw, cuts, target) : undefined;
      if (beside === false || (textOnly && !beside)) return false;
      if (!box) return true;
      // 形变造成的临时相交仍按相邻盒采样，保留静置时就延伸到玻璃下方的外阴影。
      const behind = under && !beside;
      const paint = paintOf(element, raw, false);
      if (
        !paint ||
        REPLACED.test(element.localName) ||
        element.shadowRoot ||
        (css.display === 'list-item' && set(css.listStyleType)) ||
        (paint.length > 0 && element.getClientRects().length > 1) ||
        (behind && textOverlaps(element, raw, target, (line) => clipped(line, cuts)))
      )
        return !behind;
      if (!paint.length) return true;
      if (compare(element, host) > 0) return !behind;
      let opacity = 1;
      for (const node of chain(element)) {
        if (node.contains(host)) break;
        opacity *= Number(style(node).opacity || '1');
      }
      found.push({ element, boxes: paint.map((item) => ({ ...item, opacity, clips: cuts })) });
      return true;
    },
    /** The first glass among the boxes (or null). */
    glass: () => lowers[0] ?? null,
    /** All lower glasses among the boxes. */
    glasses: (): readonly Element[] => lowers,
    /** All boxes, in the order in which the browser paints them. */
    list: (): FlatBox[] =>
      found
        .filter(({ element }) => !scene || compare(element, scene) > 0)
        .sort((a, b) => compare(a.element, b.element))
        .flatMap(({ boxes }) => boxes),
  };
}

/** The boxes by their place in the scene, so that scrolling the page changes nothing. */
export function signFlatBoxes(
  boxes: readonly FlatBox[],
  origin: Readonly<{ left: number; top: number }>
): string {
  const number = (value: number) => Math.round(value * 64) / 64;
  const place = ({ x, y, width, height, corners }: Shape) => [
    ...[x - origin.left, y - origin.top, width, height].map(number),
    ...corners.flatMap((corner) => [number(corner.x), number(corner.y)]),
  ];
  return boxes.length
    ? JSON.stringify(
        boxes.map(({ shape, hole, shadow, gradient, light, glass, color, opacity, clips }) => [
          place(shape),
          shadow,
          gradient,
          light && {
            ...light,
            x: number(light.x - origin.left),
            y: number(light.y - origin.top),
          },
          glass?.id,
          hole && place(hole),
          color,
          opacity,
          clips.map(place),
        ])
      )
    : '';
}

const canvases = new WeakMap<Document, HTMLCanvasElement>();
/**
 * The scene and the flat boxes over it, for the area that the glass can read. `origin` is the place
 * of the scene in the viewport; without a scene the boxes cover the area alone.
 */
export function composeFlatBackdrop(
  document: Document,
  scene: HTMLCanvasElement | null,
  origin: Readonly<{ left: number; top: number }>,
  area: Area,
  boxes: readonly FlatBox[],
  dpr: number
) {
  // On whole pixels of the scene, so that copying it does not soften it.
  const x = Math.floor((area.left - origin.left) * dpr);
  const y = Math.floor((area.top - origin.top) * dpr);
  const width = Math.max(1, Math.ceil((area.right - origin.left) * dpr) - x);
  const height = Math.max(1, Math.ceil((area.bottom - origin.top) * dpr) - y);
  let canvas = canvases.get(document);
  if (!canvas) canvases.set(document, (canvas = document.createElement('canvas')));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('backdrop-2d-context-unavailable');
  canvas.width = width;
  canvas.height = height;
  if (scene) context.drawImage(scene, x, y, width, height, 0, 0, width, height);
  context.setTransform(dpr, 0, 0, dpr, -(origin.left * dpr + x), -(origin.top * dpr + y));
  const trace = (shape: Shape) =>
    context.roundRect(shape.x, shape.y, shape.width, shape.height, shape.corners);
  for (const { shape, hole, shadow, gradient, light, glass, color, opacity, clips } of boxes) {
    context.save();
    for (const clip of clips) {
      context.beginPath();
      trace(clip);
      context.clip();
    }
    context.globalAlpha = opacity;
    if (shadow && hole) {
      // Only the outside, and only the shadow: its caster stands far outside the picture.
      context.beginPath();
      context.rect(area.left - 1, area.top - 1, width / dpr + 2, height / dpr + 2);
      trace(hole);
      context.clip('evenodd');
      const away = 2 * (width / dpr) + shape.width + shadow.blur;
      context.shadowColor = color;
      context.shadowBlur = shadow.blur * dpr;
      context.shadowOffsetX = (shadow.x + away) * dpr;
      context.shadowOffsetY = shadow.y * dpr;
      context.fillStyle = '#000';
      context.beginPath();
      trace({ ...shape, x: shape.x - away });
      context.fill();
    } else if (glass?.image) {
      // The picture has the rounded edge of its shape already.
      context.drawImage(glass.image, shape.x, shape.y, shape.width, shape.height);
    } else {
      if (gradient) {
        const [x, y] = [shape.x + shape.width / 2, shape.y + shape.height / 2];
        const [dx, dy] = [gradient.x / 2, gradient.y / 2];
        const run = context.createLinearGradient(x - dx, y - dy, x + dx, y + dy);
        for (const { at, color } of gradient.stops) run.addColorStop(at, color);
        context.fillStyle = run;
      } else if (light) {
        const { x, y, radius, stops } = light;
        const run = context.createRadialGradient(x, y, 0, x, y, radius);
        for (const { at, color } of stops) run.addColorStop(at, color);
        context.fillStyle = run;
      } else context.fillStyle = color;
      context.beginPath();
      trace(shape);
      if (hole) trace(hole);
      context.fill('evenodd');
    }
    context.restore();
  }
  const { data } = context.getImageData(0, 0, width, height);
  return {
    width,
    height,
    pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    left: origin.left + x / dpr,
    top: origin.top + y / dpr,
  };
}
