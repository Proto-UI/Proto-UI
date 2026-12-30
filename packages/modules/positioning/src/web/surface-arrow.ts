import type { OverlayPlacement } from './anchored-position';

export interface ArrowOptions {
  arrowWidth?: number;
  arrowHeight?: number;
  /** The least distance from the arrow to the ends of the edge, such as the corner radius. */
  arrowPadding?: number;
}

/** The edge of the surface towards its anchor, and where that edge starts. */
const EDGE = {
  bottom: ['top', 'left'],
  top: ['bottom', 'left'],
  right: ['left', 'top'],
  left: ['right', 'top'],
} as const;

const arrows = new WeakMap<HTMLElement, { parts: HTMLElement[]; drawn: string }>();

/**
 * Draws the arrow of a surface beside its anchor, whose middle is at `at` along the edge of length
 * `edge`. It inherits its colours, so they follow those of the surface at every moment.
 */
export function drawArrow(
  root: HTMLElement,
  side: OverlayPlacement,
  at: number,
  edge: number,
  { arrowWidth: width = 0, arrowHeight: height = 0, arrowPadding: padding = 0 }: ArrowOptions
): void {
  const last = arrows.get(root);
  const middle = width / 2;
  const reach = middle + Math.max(0, padding);
  if (!(width > 0 && height > 0 && at >= reach && at <= edge - reach)) {
    last?.parts.forEach((part) => part.remove());
    arrows.delete(root);
    return;
  }
  const [near, along] = EDGE[side];
  const doc = root.ownerDocument;
  const style = doc.defaultView?.getComputedStyle(root);
  const widthOf = (name: string) =>
    Number.parseFloat(style?.getPropertyValue(`border-${name}-width`) ?? '') || 0;
  const [border, start] = [widthOf(near), widthOf(along)];
  const drawn = [side, at, width, height, border, start].join();
  if (last?.drawn === drawn && last.parts.every((part) => part.parentNode === root)) return;
  last?.parts.forEach((part) => part.remove());

  // Its box reaches over the border to the content, `depth` long. A point is given by its place
  // along the edge and its distance from the content.
  const depth = height + border;
  const polygon = (points: readonly (readonly [number, number])[]) =>
    `polygon(${points
      .map(([along, out]) => {
        const across = near === 'top' || near === 'left' ? depth - out : out;
        return near === 'top' || near === 'bottom'
          ? `${along}px ${across}px`
          : `${across}px ${along}px`;
      })
      .join(',')})`;
  // The sides of the arrow are as thick as the border, so the tip of the fill lies further in.
  const tip = depth - border * Math.hypot(1, height / middle);
  const half = (out: number) => ((tip - out) * middle) / height;
  const [length, breadth] =
    near === 'top' || near === 'bottom' ? ['width', 'height'] : ['height', 'width'];
  const part = (css: string, points: readonly (readonly [number, number])[]) => {
    const element = doc.createElement('span');
    element.dataset.puiArrow = '';
    element.setAttribute('aria-hidden', 'true');
    element.style.cssText =
      `position:absolute;box-sizing:content-box;margin:0;padding:0;pointer-events:none;` +
      `${near}:${-depth}px;${along}:${at - start - middle}px;${length}:${width}px;` +
      `clip-path:${polygon(points)};${css}`;
    root.append(element);
    return element;
  };
  const parts = [
    part(`${breadth}:${depth}px;border:0;background:inherit;`, [
      [middle, tip],
      [middle + half(0), 0],
      [middle - half(0), 0],
    ]),
  ];
  if (border)
    parts.push(
      // Only a border can inherit the colour of a border.
      part(
        `${breadth}:0;border:0 solid;border-${near}-width:${depth}px;border-${near}-color:inherit;`,
        [
          [middle, depth],
          [width, border],
          [middle + half(border), border],
          [middle, tip],
          [middle - half(border), border],
          [0, border],
        ]
      )
    );
  arrows.set(root, { parts, drawn });
}
