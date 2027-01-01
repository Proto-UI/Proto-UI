import { LIQUID_GLASS_OPTICS as K } from './liquid-glass-optics.generated';

const SVG = 'http://www.w3.org/2000/svg';
/** Room around a label for what the lens moves, in px. */
const PAD = 48;
// Fitted to the held lens of Apple's tab bar, 73.4 pt high, which bends its labels less than the
// page: over which part of the height, how far, and with which curve.
const ZONE = 0.175;
const REACH = 0.214;
const CURVE = 1.62;
/** The blur of what is bent, as a share of the height. */
const SOFT = 0.007;
// The glass parts the light into seven rays. Here the three on each side are one, two steps out. Each
// colour takes its share of them: red mostly from one side, blue from the other, green from the middle.
const RAY = 2;
const [red, green] = [
  [K.lensThinRed5 + K.lensThinRed6 + K.lensThinRed7, K.lensThinRed4],
  [K.lensThinGreen1 + K.lensThinGreen2 + K.lensThinGreen3, K.lensThinGreen4],
] as const;
const RED = [red[0], red[1], 1 - red[0] - red[1]] as const;
const SHARES = [RED, [green[0], 1 - 2 * green[0], green[0]], [...RED].reverse()] as const;
/** The largest shift in the maps, as a share of the height. */
const MOST = REACH + (RAY * K.lensThinSplitAcrossB) / 2;
/** How far one step parts across and along, and how far from the edge that ends, as shares of the height. */
type Split = Readonly<{ across: number; along: number; fade: number }>;
/** Of a lens with this height, in px. */
function splitOf(height: number): Split {
  const { lensThinSideA: small, lensThinSideB: large } = K;
  const grown = Math.min(1, Math.max(0, (height - small) / (large - small)));
  const mix = (a: number, b: number) => a + (b - a) * grown;
  return {
    across: mix(K.lensThinSplitAcrossA, K.lensThinSplitAcrossB),
    along: mix(K.lensThinSplitAlongA, K.lensThinSplitAlongB),
    fade: mix(K.lensThinSplitFadeA, K.lensThinSplitFadeB) / height,
  };
}
/** Rows of the map. It is scaled to the lens. */
const ROWS = 220;
let made = 0;
/** One map in three pieces. Only the middle stretches, so the ends keep their shape. */
type Pieces = Readonly<{ middle: string; left: string; right: string }>;
type Maps = Readonly<{ bends: readonly Pieces[]; corner: number; shrink: string }>;

export type LabelBend = Readonly<{
  /** The lens as it is shown, in px of the window, and the radius of its corners. */
  lens: DOMRect;
  radius: number;
  /** The height of the lens at its full size, in px of the layout. */
  full: number;
  /** 0 at rest, 1 when the lens has its full size. */
  share: number;
  /** How many times as large a label is under the full lens. */
  grow: number;
  /** CSS colours, under the lens and beside it. */
  ink: string;
  plain: string;
  /** What a missing ray lets through: about the colour of the glass. Asked for once. */
  ground: () => string;
}>;

const bent = new WeakSet<Element>();
/** A filter of ours changes neither the order nor the place of the element. */
export const isBentLabel = (element: Element): boolean => bent.has(element);

/**
 * Where the lens gets each place from. Red and green are the shift. Blue is 0 beside the lens, a half
 * where it bends and full where it does not; between the two the soft picture turns into the sharp
 * one. `ray` is 1, 0 or -1 for one side, the middle and the other side.
 */
function drawMap(
  document: Document,
  aspect: number,
  corner: number,
  ray: number,
  split: Split
): Pieces | null {
  const canvas = document.createElement('canvas');
  const [width, height] = [Math.round(ROWS * aspect), ROWS];
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d');
  if (!context) return null;
  const picture = context.createImageData(width, height);
  const radius = Math.min(corner * height, width / 2, height / 2);
  const zone = ZONE * height;
  const look = (x: number, y: number) => {
    const across = Math.max(Math.abs(x) - (width / 2 - radius), 0);
    const down = Math.max(Math.abs(y) - (height / 2 - radius), 0);
    const far = Math.hypot(across, down);
    const depth =
      far > 0 ? radius - far : Math.min(width / 2 - Math.abs(x), height / 2 - Math.abs(y));
    const near = Math.min(1, Math.max(0, 1 - depth / zone));
    const pull = far > 0 ? (REACH * (1 - (1 - near ** CURVE) ** (1 / CURVE))) / far : 0;
    return { depth, x: -Math.sign(x) * across * pull, y: -Math.sign(y) * down * pull };
  };
  for (let row = 0, at = 0; row < height; row++)
    for (let column = 0; column < width; column++, at += 4) {
      const [x, y] = [column + 0.5 - width / 2, row + 0.5 - height / 2];
      const { depth } = look(x, y);
      const part =
        ray * RAY * Math.min(1, Math.max(0, 2 - (2 * Math.max(depth, 0)) / (split.fade * height)));
      const [aside, along] = [part * split.across * y, part * split.along * x];
      const from = look(x + aside, y + along);
      picture.data[at] = 128 + (127 * (from.x + aside / height)) / MOST;
      picture.data[at + 1] = 128 + (127 * (from.y + along / height)) / MOST;
      const inside = Math.min(1, Math.max(0, depth + 0.5));
      picture.data[at + 2] = 127.5 * (inside + Math.min(1, Math.max(0, 5 * (depth / zone - 0.8))));
      picture.data[at + 3] = 255;
    }
  const end = Math.round(radius);
  const piece = (x: number, wide: number) => {
    canvas.width = Math.max(1, wide);
    context.putImageData(picture, -x, 0);
    return canvas.toDataURL();
  };
  return {
    middle: piece(end, width - 2 * end),
    left: piece(0, end),
    right: piece(width - end, end),
  };
}

/** Moves each place away from the middle in proportion: the picture gets smaller. */
function drawShrink(document: Document): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const picture = context.createImageData(128, 128);
  for (let row = 0, at = 0; row < 128; row++)
    for (let column = 0; column < 128; column++, at += 4) {
      picture.data[at] = 128 + 127 * ((column + 0.5) / 64 - 1);
      picture.data[at + 1] = 128 + 127 * ((row + 0.5) / 64 - 1);
      picture.data[at + 2] = 128;
      picture.data[at + 3] = 255;
    }
  context.putImageData(picture, 0, 0);
  return canvas.toDataURL();
}

/** The filter of one label. Only its numbers change while the lens moves. */
function createLabelFilter(document: Document, holder: Element, { bends, corner, shrink }: Maps) {
  const add = (parent: Element, name: string, values: Record<string, string | number> = {}) => {
    const node = parent.appendChild(document.createElementNS(SVG, name));
    for (const key in values) node.setAttribute(key, String(values[key]));
    return node;
  };
  const set = (node: Element, values: Record<string, number | string>) => {
    for (const key in values) {
      const value = values[key]!;
      const text = String(typeof value === 'number' ? Math.round(value * 1e3) / 1e3 : value);
      if (node.getAttribute(key) !== text) node.setAttribute(key, text);
    }
  };
  const id = `pui-lens-label-${++made}`;
  const filter = add(holder, 'filter', {
    id,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });
  add(filter, 'feFlood', { 'flood-color': 'rgb(128 128 0)', result: 'even' });
  // The ends lie over the middle, which goes on a little under them, so no seam shows.
  const images = (['middle', 'left', 'right'] as const).map((part) =>
    bends.map((pieces, channel) => {
      const image = add(filter, 'feImage', { preserveAspectRatio: 'none', href: pieces[part] });
      image.setAttribute('result', `${part}${channel}`);
      return image;
    })
  );
  for (const channel of bends.keys()) {
    const merge = add(filter, 'feMerge', { result: `map${channel}` });
    for (const name of ['even', `middle${channel}`, `left${channel}`, `right${channel}`])
      add(merge, 'feMergeNode', { in: name });
  }
  add(filter, 'feColorMatrix', {
    in: 'map1',
    values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0',
    result: 'place',
  });
  for (const [result, tableValues] of [
    ['inside', '0 1 1'],
    ['even part', '0 0 1'],
  ] as const) {
    const pick = add(filter, 'feComponentTransfer', { in: 'place', result });
    add(pick, 'feFuncA', { type: 'table', tableValues });
  }
  const soft = add(filter, 'feGaussianBlur', { in: 'SourceGraphic', result: 'soft' });
  // Each ray is its own picture of the label, from its own map.
  const rays = bends.map((_, channel) => {
    // Half of 255 is no whole number, so the colour for no shift is a little too bright.
    const level = add(filter, 'feOffset', { in: 'soft', result: `level${channel}` });
    const shift = add(filter, 'feDisplacementMap', {
      in: `level${channel}`,
      in2: `map${channel}`,
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result: `ray${channel}`,
    });
    const paint = add(filter, 'feColorMatrix', { in: `ray${channel}`, result: `paint${channel}` });
    return { level, shift, paint };
  });
  const sum = { operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0 };
  add(filter, 'feComposite', { ...sum, in: 'paint0', in2: 'paint1', result: 'two' });
  add(filter, 'feComposite', { ...sum, in: 'two', in2: 'paint2', result: 'colours' });
  const any = add(filter, 'feMerge', { result: 'any' });
  for (const channel of [0, 1, 2]) add(any, 'feMergeNode', { in: `ray${channel}` });
  add(filter, 'feComposite', { operator: 'in', in: 'colours', in2: 'any' });
  add(filter, 'feComposite', { operator: 'in', in2: 'inside' });
  add(filter, 'feComposite', { operator: 'out', in2: 'even part', result: 'bent' });
  // The labels end with the parent, so its edge is mirrored without them.
  const room = add(filter, 'feFlood', { result: 'room' });
  add(filter, 'feComposite', { operator: 'in', in: 'bent', in2: 'room', result: 'rim' });
  // Where nothing is bent the letters keep their edges.
  const inner = add(filter, 'feFlood', {});
  add(filter, 'feComposite', { operator: 'in', in2: 'SourceAlpha' });
  add(filter, 'feComposite', { operator: 'in', in2: 'even part', result: 'under' });
  // Beside the lens the label has its own size. A little blur stands in for the missing smoothing.
  const back = add(filter, 'feOffset', { in: 'SourceAlpha', result: 'large' });
  const middle = add(filter, 'feImage', { preserveAspectRatio: 'none', href: shrink });
  middle.setAttribute('result', 'middle');
  const small = add(filter, 'feDisplacementMap', {
    in: 'large',
    in2: 'middle',
    xChannelSelector: 'R',
    yChannelSelector: 'G',
  });
  const fine = add(filter, 'feGaussianBlur', { result: 'small' });
  const plain = add(filter, 'feFlood', {});
  add(filter, 'feComposite', { operator: 'in', in2: 'small' });
  add(filter, 'feComposite', { operator: 'out', in2: 'inside', result: 'beside' });
  add(filter, 'feComposite', { ...sum, in: 'rim', in2: 'under', result: 'lens' });
  add(filter, 'feComposite', { ...sum, in: 'lens', in2: 'beside' });

  let colours = '';
  return {
    value: `url(#${id})`,
    update(label: Element, bend: LabelBend, ink: readonly number[], ground: readonly number[]) {
      const box = label.getBoundingClientRect();
      const wide = (label as HTMLElement).offsetWidth || box.width;
      const scale = box.width / wide || 1;
      const { lens, share } = bend;
      set(filter, {
        x: -PAD,
        y: -PAD,
        width: box.width / scale + 2 * PAD,
        height: box.height / scale + 2 * PAD,
      });
      const [left, width] = [(lens.x - box.x) / scale, lens.width / scale];
      const end = Math.min(corner * lens.height, lens.width / 2) / scale;
      const under = Math.min(1, end);
      const rows = { y: (lens.y - box.y) / scale, height: lens.height / scale };
      const columns = [
        { x: left + end - under, width: width - 2 * (end - under) },
        { x: left, width: end },
        { x: left + width - end, width: end },
      ];
      images.forEach((parts, at) => {
        for (const image of parts) set(image, { ...columns[at]!, ...rows });
      });
      const parent = label.parentElement!.getBoundingClientRect();
      set(room, {
        x: (parent.x - box.x) / scale,
        y: (parent.y - box.y) / scale,
        width: parent.width / scale,
        height: parent.height / scale,
      });
      set(soft, { stdDeviation: ((SOFT * lens.height) / scale) * share });
      const [across, down] = [box.width / scale, box.height / scale];
      const half = Math.max(across, down) / 2 + PAD;
      set(middle, { x: across / 2 - half, y: down / 2 - half, width: 2 * half, height: 2 * half });
      const less = (half * (bend.grow - 1) * share * 255) / 127;
      const even = (128 / 255 - 0.5) * less;
      set(fine, {
        stdDeviation: less ? 0.5 / (label.ownerDocument.defaultView!.devicePixelRatio || 1) : 0,
      });
      set(back, { dx: even, dy: even });
      set(small, { scale: less });
      const most = ((MOST * lens.height) / scale) * share;
      for (const { level, shift } of rays) {
        const reach = (most * 255) / 127;
        const off = (128 / 255 - 0.5) * reach;
        set(level, { dx: off, dy: off });
        set(shift, { scale: reach });
      }
      const now = JSON.stringify([bend.ink, bend.plain, ground]);
      if (now === colours) return;
      colours = now;
      set(plain, { 'flood-color': bend.plain });
      set(inner, { 'flood-color': bend.ink });
      rays.forEach(({ paint }, ray) => {
        const row = (at: number) => {
          const share = SHARES[at]![ray]!;
          return `0 0 0 ${share * (ink[at]! - ground[at]!)} ${share * ground[at]!}`;
        };
        set(paint, { values: `${row(0)} ${row(1)} ${row(2)} 0 0 0 0 1` });
      });
    },
    remove: () => filter.remove(),
  };
}

/** What is painted over the lens in the same parent. */
function labelsOver(host: HTMLElement, lens: DOMRect): HTMLElement[] {
  const window = host.ownerDocument.defaultView!;
  const level = (element: Element) => {
    const css = window.getComputedStyle(element);
    return css.position === 'static' ? null : Number(css.zIndex) || 0;
  };
  const own = level(host) ?? 0;
  return Array.from(host.parentElement?.children ?? []).filter((element) => {
    if (element === host) return false;
    const box = element.getBoundingClientRect();
    // A picture has no single colour, so it stays as it is.
    if (element.querySelector('img, picture, video, canvas, iframe, image')) return false;
    if (!box.width || box.left >= lens.right || box.right <= lens.left) return false;
    if (box.top >= lens.bottom || box.bottom <= lens.top) return false;
    const its = level(element);
    if (its === null || its < own) return false;
    return its > own || !!(host.compareDocumentPosition(element) & 4);
  }) as HTMLElement[];
}

/** Bends and colours the labels that lie over a lens, as the glass under them does. */
export function createLensLabels(
  host: HTMLElement,
  resolve: (color: string) => readonly number[] | null
) {
  if (!host.animate) return null;
  const document = host.ownerDocument;
  const window = document.defaultView!;
  const holder = document.createElementNS(SVG, 'svg');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  type Label = { filter: ReturnType<typeof createLabelFilter>; shown: Animation; grown: string };
  const labels = new Map<Element, Label>();
  /** Null before the first use, false while they are not decoded. */
  let maps: Maps | false | null = null;
  let last: LabelBend | null = null;
  let ground: readonly number[] | null = null;
  let frame = 0;
  let places = '';

  function drop(element: Element, { filter, shown }: Label) {
    shown.cancel();
    filter.remove();
    bent.delete(element);
    labels.delete(element);
  }
  function update(bend: LabelBend) {
    last = bend;
    const { lens, radius, full } = bend;
    if (maps === null) {
      const corner = Math.min(radius, lens.width / 2, lens.height / 2) / lens.height;
      const bends = [1, 0, -1].map((ray) =>
        drawMap(document, lens.width / lens.height, radius / lens.height, ray, splitOf(full))
      ) as Pieces[];
      const shrink = drawShrink(document);
      if (!bends.every(Boolean) || !shrink) return;
      maps = false;
      host.append(holder);
      const ready = [...bends.flatMap((pieces) => Object.values(pieces)), shrink].map((src) => {
        const picture = new window.Image();
        picture.src = src;
        return picture.decode();
      });
      // Until the maps are there the labels look as their style says.
      Promise.all(ready).then(
        () => {
          maps = { bends, corner, shrink };
          if (last) update(last);
        },
        () => {}
      );
    }
    if (!maps) return;
    const ink = resolve(bend.ink);
    ground ??= resolve(bend.ground());
    if (!ink || !ground) return;
    const over = labelsOver(host, lens);
    for (const [element, label] of labels)
      if (!over.includes(element as HTMLElement)) drop(element, label);
    let moving = false;
    let now = '';
    for (const element of over) {
      let label = labels.get(element);
      if (!label) {
        const filter = createLabelFilter(document, holder, maps);
        const value = { filter: filter.value };
        const shown = element.animate([value, value], { duration: 1, fill: 'both' });
        shown.pause();
        labels.set(element, (label = { filter, shown, grown: '' }));
        bent.add(element);
      }
      const grown = `${1 + (bend.grow - 1) * bend.share}`;
      if (label.grown !== grown) {
        label.grown = grown;
        const value = { filter: label.filter.value, scale: grown };
        (label.shown.effect as KeyframeEffect).setKeyframes([value, value]);
      }
      label.filter.update(element, bend, ink, ground);
      moving ||= element.getAnimations().some((one) => one.playState === 'running');
      const { x, y, width } = element.getBoundingClientRect();
      now += `${x} ${y} ${width} `;
    }
    // A label that grows on its own moves under a lens that stands still.
    moving ||= now !== places;
    places = now;
    if (moving && !frame)
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (last) update({ ...last, lens: host.getBoundingClientRect() });
      });
  }
  return {
    update,
    clear() {
      last = null;
      ground = null;
      maps = null;
      window.cancelAnimationFrame(frame);
      frame = 0;
      for (const [element, label] of labels) drop(element, label);
      holder.remove();
    },
  };
}
export type LensLabels = NonNullable<ReturnType<typeof createLensLabels>>;
