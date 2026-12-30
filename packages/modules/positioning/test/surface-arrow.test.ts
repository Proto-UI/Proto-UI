import { afterEach, expect, it } from 'vitest';
import { drawArrow } from '../src/web/surface-arrow';

const arrow = { arrowWidth: 20, arrowHeight: 10, arrowPadding: 6 };
const parts = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[data-pui-arrow]')].map(({ style }) => style);

afterEach(() => document.body.replaceChildren());

it('draws the arrow on the edge towards the anchor, in the colours of the surface', () => {
  const root = document.createElement('div');
  root.style.cssText = 'border: 2px solid red; background: white';
  document.body.append(root);
  drawArrow(root, 'bottom', 150, 300, arrow);
  const [fill, sides] = parts(root);
  // The box starts at the content, so it reaches over the border, and its middle is at 150.
  expect(fill).toMatchObject({ top: '-12px', left: '138px', width: '20px', height: '12px' });
  expect(fill!.background).toBe('inherit');
  expect(sides!.borderTopColor).toBe('inherit');

  drawArrow(root, 'left', 50, 100, arrow);
  expect(parts(root)).toHaveLength(2);
  expect(parts(root)[0]).toMatchObject({ right: '-12px', top: '38px', width: '12px' });
});

it('draws no arrow where it would reach a corner, and none without a size', () => {
  const root = document.createElement('div');
  document.body.append(root);
  drawArrow(root, 'bottom', 16, 300, arrow);
  // Without a border there is only the inside.
  expect(parts(root)).toHaveLength(1);
  for (const [at, options] of [
    [15, arrow],
    [285, arrow],
    [150, {}],
  ] as const) {
    drawArrow(root, 'bottom', 150, 300, arrow);
    drawArrow(root, 'bottom', at, 300, options);
    expect(root.childElementCount).toBe(0);
  }
});
