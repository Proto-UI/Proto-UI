import { describe, expect, it } from 'vitest';
import { createAnchorMorph, meltField, meltOutline, type Box } from '../src/web/anchor-morph';

// The picker of iOS 26.2 in the simulator, filmed at a tenth of its speed
// (`experiments/apple-glass-reference/controls.md`, "Menu from a button").
const MENU: Box = { x: 70, y: 131.7, width: 250, height: 314, radius: 34 };
const CONTROL: Box = { x: 146.7, y: 411.35, width: 96.6, height: 34.3, radius: 17.15 };
const OPEN = { response: 0.34, damping: 0.75 };
const CLOSE = { response: 0.49, damping: 0.8 };
/** ms, width, height and middle of the menu. */
const OPENING = [
  [0, 14, 14, 428.7],
  [33, 50, 52, 399.7],
  [67, 112, 124, 342.1],
  [100, 168, 196, 296.8],
  [133, 209, 254, 274.6],
  [167, 236, 293, 269.8],
  [200, 250, 314, 273.3],
  [250, 257, 324, 281.2],
  [300, 256, 322, 286.5],
  [400, 251, 316, 289.3],
] as const;
const CLOSING = [
  [0, 250, 314, 289],
  [33, 233, 288, 266],
  [67, 195, 234, 271],
  [100, 153, 176, 303],
  [150, 96, 104, 357],
  [200, 55, 57, 395],
  [300, 17, 17, 426],
  [400, 10, 10, 431],
] as const;

/** ms and width of the band that bends the rows. */
const BEND = [
  [0, 20],
  [33, 28.5],
  [67, 41.9],
  [100, 46.9],
  [133, 41.5],
  [167, 33],
  [200, 25],
  [250, 15],
  [300, 9],
  [400, 2.7],
] as const;

const middle = (box: Box) => box.y + box.height / 2;

describe('the way of a panel out of its control', () => {
  it.each([
    ['opens', true, OPEN, OPENING],
    ['closes', false, CLOSE, CLOSING],
  ] as const)('%s as the menu of iOS does', (_, open, spring, film) => {
    const morph = createAnchorMorph();
    morph.settle(!open);
    morph.turn(open);
    let now = 0;
    const errors = film.map(([ms, width, height, y]) => {
      for (; now < ms; now++) morph.advance(spring, 0.001);
      const { panel } = morph.shape(MENU, CONTROL);
      return [panel.width - width, panel.height - height, middle(panel) - y].map(Math.round);
    });
    for (const [width, height, y] of errors) {
      expect(Math.max(Math.abs(width!), Math.abs(height!))).toBeLessThanOrEqual(3);
      expect(Math.abs(y!)).toBeLessThanOrEqual(open ? 5 : 9);
    }
  });

  it('bends the rows most while the panel grows, and not at rest or while it closes', () => {
    const morph = createAnchorMorph();
    morph.turn(true);
    let now = 0;
    for (const [ms, width] of BEND) {
      for (; now < ms; now++) morph.advance(OPEN, 0.001);
      expect(Math.abs(morph.shape(MENU, CONTROL).bend - width)).toBeLessThan(3);
    }
    for (let i = 0; i < 600; i++) morph.advance(OPEN, 0.001);
    expect(morph.shape(MENU, CONTROL)).toMatchObject({
      bend: expect.closeTo(0, 1),
      ink: expect.closeTo(1, 3),
    });
    morph.turn(false);
    for (let i = 0; i < 100; i++) morph.advance(CLOSE, 0.001);
    expect(morph.shape(MENU, CONTROL).bend).toBeLessThan(0.5);
  });

  it('turns round from where it is, and ends at rest', () => {
    const morph = createAnchorMorph();
    morph.turn(true);
    for (let i = 0; i < 90; i++) morph.advance(OPEN, 0.001);
    const before = morph.shape(MENU, CONTROL);
    morph.turn(false);
    morph.advance(CLOSE, 0.001);
    const after = morph.shape(MENU, CONTROL);
    expect(Math.abs(after.panel.width - before.panel.width)).toBeLessThan(3);
    expect(Math.abs(middle(after.panel) - middle(before.panel))).toBeLessThan(3);
    let steps = 0;
    while (!morph.resting && steps < 200) {
      morph.advance(CLOSE, 0.01);
      steps++;
    }
    // The base keeps a closing list for 700 ms.
    expect(steps).toBeLessThan(70);
  });

  it('is one drop with its tip at the control, and ends as the box of the panel', () => {
    const area = { x: 0, y: 40, width: 390, height: 480 };
    const outline = (ms: number) => {
      const morph = createAnchorMorph();
      morph.turn(true);
      for (let i = 0; i < ms; i++) morph.advance(OPEN, 0.001);
      const shape = morph.shape(MENU, CONTROL);
      const at = { x: 195, y: middle(shape.panel) };
      return { at, shape, points: meltOutline(meltField(shape, area), at) };
    };
    const drop = outline(67);
    const down = Math.max(...drop.points.map(({ y }) => y)) - drop.at.y;
    const up = drop.at.y - Math.min(...drop.points.map(({ y }) => y));
    expect(down).toBeGreaterThan(1.1 * up);
    const { points } = outline(900);
    const [left, right] = [
      Math.min(...points.map(({ x }) => x)),
      Math.max(...points.map(({ x }) => x)),
    ];
    expect(right - left).toBeCloseTo(MENU.width, 0);
  });
});
