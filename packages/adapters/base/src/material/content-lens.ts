const SVG = 'http://www.w3.org/2000/svg';
let made = 0;

/** How the content of an element is bent now. Places and distances are px of that element. */
export type ContentBend = Readonly<{
  /** The part of the element that can be bent. Nothing is shown outside it. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Distance of the places at which `from` is asked. The bend between them is even. */
  step: number;
  /** The largest shift in one direction. */
  most: number;
  /** Blur of the content before it is bent, as a sigma. */
  blur?: number;
  /** Writes how far from this place its content comes: positive is from the right and from below. */
  from(x: number, y: number, shift: [number, number]): void;
}>;

/**
 * Bends the content of an element as the edge of a glass does. `element` has to be in the same tree
 * as the content. `bend` gives the value of the CSS property `filter` for the content; without that
 * value the content is as sharp as before. Only the picture moves: hits and focus keep their places.
 */
export function createContentLens(document: Document) {
  const map = document.createElement('canvas');
  const context = map.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const id = `pui-content-lens-${++made}`;
  const element = document.createElementNS(SVG, 'svg');
  element.setAttribute('aria-hidden', 'true');
  element.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  const add = (parent: Element, name: string, values: Record<string, string | number>) => {
    const node = parent.appendChild(document.createElementNS(SVG, name));
    for (const key in values) node.setAttribute(key, String(values[key]));
    return node;
  };
  const filter = add(element, 'filter', {
    id,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });
  // Under the map lies the colour for no shift. A map that is not decoded yet then bends nothing.
  add(filter, 'feFlood', { 'flood-color': 'rgb(128 128 128)', result: 'even' });
  const image = add(filter, 'feImage', { preserveAspectRatio: 'none', result: 'image' });
  const merge = add(filter, 'feMerge', { result: 'map' });
  for (const name of ['even', 'image']) add(merge, 'feMergeNode', { in: name });
  const soft = add(filter, 'feGaussianBlur', { in: 'SourceGraphic' });
  // Half of 255 is no whole number, so the colour for no shift is a little too bright.
  const level = add(filter, 'feOffset', { result: 'content' });
  const bent = add(filter, 'feDisplacementMap', {
    in: 'content',
    in2: 'map',
    xChannelSelector: 'R',
    yChannelSelector: 'G',
  });
  const set = (node: Element, values: Record<string, number>) => {
    for (const key in values) node.setAttribute(key, String(Math.round(values[key]! * 1e3) / 1e3));
  };
  const shift: [number, number] = [0, 0];

  return {
    element,
    bend({ x, y, width, height, step, most, blur = 0, from }: ContentBend): string {
      const columns = Math.max(1, Math.ceil(width / step));
      const rows = Math.max(1, Math.ceil(height / step));
      if (map.width !== columns) map.width = columns;
      if (map.height !== rows) map.height = rows;
      const picture = context.createImageData(columns, rows);
      const { data } = picture;
      for (let row = 0, at = 0; row < rows; row++)
        for (let column = 0; column < columns; column++, at += 4) {
          from(x + (column + 0.5) * step, y + (row + 0.5) * step, shift);
          data[at] = 128 + (127 * shift[0]) / most;
          data[at + 1] = 128 + (127 * shift[1]) / most;
          data[at + 2] = 128;
          data[at + 3] = 255;
        }
      context.putImageData(picture, 0, 0);
      const box = { x, y, width: columns * step, height: rows * step };
      set(filter, box);
      set(image, box);
      image.setAttribute('href', map.toDataURL());
      const scale = (most * 255) / 127;
      set(soft, { stdDeviation: blur });
      const off = (128 / 255 - 0.5) * scale;
      set(level, { dx: off, dy: off });
      set(bent, { scale });
      return `url(#${id})`;
    },
  };
}
export type ContentLens = NonNullable<ReturnType<typeof createContentLens>>;
