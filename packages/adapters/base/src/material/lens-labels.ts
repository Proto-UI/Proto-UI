const SVG = 'http://www.w3.org/2000/svg';
/** Room around a label for what the lens moves, in px. */
const PAD = 48;
// Fitted to the held lens of Apple's tab bar, 73.4 pt high, which bends its labels less than the
// page: over which part of the height, how far, and with which curve.
const ZONE = 0.18;
const REACH = 0.177;
const CURVE = 1.6;
/** The blur of what is bent, as a share of the height. */
const SOFT = 0.011;
/** How much further red comes from, and blue less far. */
const SPLIT = 0.1;
/** Rows of the map. It is scaled to the lens. */
const ROWS = 220;
let made = 0;

export type LabelBend = Readonly<{
  /** The lens as it is shown, in px of the window, and the radius of its corners. */
  lens: DOMRect;
  radius: number;
  /** 0 at rest, 1 when the lens has its full size. */
  share: number;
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
 * where it bends and full where it does not; between the
 * two the soft picture turns into the sharp one.
 */
function drawMap(document: Document, aspect: number, corner: number): string | null {
  const canvas = document.createElement('canvas');
  const [width, height] = [Math.round(ROWS * aspect), ROWS];
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d');
  if (!context) return null;
  const picture = context.createImageData(width, height);
  const radius = Math.min(corner * height, width / 2, height / 2);
  const zone = ZONE * height;
  for (let row = 0, at = 0; row < height; row++)
    for (let column = 0; column < width; column++, at += 4) {
      const [x, y] = [column + 0.5 - width / 2, row + 0.5 - height / 2];
      const across = Math.max(Math.abs(x) - (width / 2 - radius), 0);
      const down = Math.max(Math.abs(y) - (height / 2 - radius), 0);
      const far = Math.hypot(across, down);
      const depth =
        far > 0 ? radius - far : Math.min(width / 2 - Math.abs(x), height / 2 - Math.abs(y));
      const near = Math.min(1, Math.max(0, 1 - depth / zone));
      const pull = far > 0 ? (1 - (1 - near ** CURVE) ** (1 / CURVE)) / far : 0;
      picture.data[at] = 128 - 127 * Math.sign(x) * across * pull;
      picture.data[at + 1] = 128 - 127 * Math.sign(y) * down * pull;
      const inside = Math.min(1, Math.max(0, depth + 0.5));
      picture.data[at + 2] = 127.5 * (inside + Math.min(1, Math.max(0, 5 * (depth / zone - 0.8))));
      picture.data[at + 3] = 255;
    }
  context.putImageData(picture, 0, 0);
  return canvas.toDataURL();
}

/** The filter of one label. Only its numbers change while the lens moves. */
function createLabelFilter(document: Document, holder: Element, url: string) {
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
  const image = add(filter, 'feImage', { preserveAspectRatio: 'none', href: url, result: 'image' });
  const merge = add(filter, 'feMerge', { result: 'map' });
  for (const name of ['even', 'image']) add(merge, 'feMergeNode', { in: name });
  add(filter, 'feColorMatrix', {
    in: 'map',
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
  // Each channel is its own picture of the label, a little further or less far away.
  const rays = [1 + SPLIT, 1, 1 - SPLIT].map((far, channel) => {
    // Half of 255 is no whole number, so the colour for no shift is a little too bright.
    const level = add(filter, 'feOffset', { in: 'soft', result: `level${channel}` });
    const shift = add(filter, 'feDisplacementMap', {
      in: `level${channel}`,
      in2: 'map',
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result: `ray${channel}`,
    });
    const paint = add(filter, 'feColorMatrix', { in: `ray${channel}`, result: `paint${channel}` });
    return { far, level, shift, paint };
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
  const plain = add(filter, 'feFlood', {});
  add(filter, 'feComposite', { operator: 'in', in2: 'SourceAlpha' });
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
      set(image, {
        x: (lens.x - box.x) / scale,
        y: (lens.y - box.y) / scale,
        width: lens.width / scale,
        height: lens.height / scale,
      });
      const parent = label.parentElement!.getBoundingClientRect();
      set(room, {
        x: (parent.x - box.x) / scale,
        y: (parent.y - box.y) / scale,
        width: parent.width / scale,
        height: parent.height / scale,
      });
      set(soft, { stdDeviation: ((SOFT * lens.height) / scale) * share });
      const most = ((REACH * lens.height) / scale) * share;
      for (const { far, level, shift } of rays) {
        const reach = (most * far * 255) / 127;
        const off = (128 / 255 - 0.5) * reach;
        set(level, { dx: off, dy: off });
        set(shift, { scale: reach });
      }
      const now = JSON.stringify([bend.ink, bend.plain, ground]);
      if (now === colours) return;
      colours = now;
      set(plain, { 'flood-color': bend.plain });
      set(inner, { 'flood-color': bend.ink });
      rays.forEach(({ paint }, channel) => {
        const row = (at: number) =>
          at === channel ? `0 0 0 ${ink[at]! - ground[at]!} ${ground[at]!}` : '0 0 0 0 0';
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
  type Label = { filter: ReturnType<typeof createLabelFilter>; shown: Animation };
  const labels = new Map<Element, Label>();
  let map: string | null = null;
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
    const { lens, radius } = bend;
    if (map === null) {
      const url = drawMap(document, lens.width / lens.height, radius / lens.height);
      if (!url) return;
      map = '';
      host.append(holder);
      const picture = new window.Image();
      picture.src = url;
      // Until the map is there the labels look as their style says.
      picture.decode().then(
        () => {
          map = url;
          if (last) update(last);
        },
        () => {}
      );
    }
    if (!map) return;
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
        const filter = createLabelFilter(document, holder, map);
        const value = { filter: filter.value };
        const shown = element.animate([value, value], { duration: 1, fill: 'both' });
        shown.pause();
        labels.set(element, (label = { filter, shown }));
        bent.add(element);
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
      map = null;
      window.cancelAnimationFrame(frame);
      frame = 0;
      for (const [element, label] of labels) drop(element, label);
      holder.remove();
    },
  };
}
export type LensLabels = NonNullable<ReturnType<typeof createLensLabels>>;
