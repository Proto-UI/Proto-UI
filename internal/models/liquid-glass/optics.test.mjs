import assert from 'node:assert/strict';
import test from 'node:test';
import { colour, direction, measures, rim, shift, sink, turns, withRim } from './optics.mjs';

const rgb = (hex) => [0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
const luma = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;

// Middle of the shape over one colour, from run 51481499410 (iOS 26.2 simulator).
const fields = [
  ['clear', 'light', 120, '000000', [19, 19, 19]],
  ['clear', 'light', 120, '808080', [152, 152, 152]],
  ['regular', 'light', 120, '000000', [177, 177, 177]],
  ['regular', 'light', 120, 'c08080', [254, 211, 214]],
  ['regular', 'light', 120, '408040', [183, 222, 184]],
  ['regular', 'dark', 120, 'f0f0f0', [88, 88, 88]],
  ['regular', 'dark', 120, '8080c0', [59, 57, 97]],
  ['regular', 'light', 56, '303030', [34, 34, 34]],
  ['regular', 'light', 56, '404040', [173, 173, 173]],
  ['regular', 'light', 56, '80c080', [202, 239, 202]],
  ['regular', 'dark', 56, '804040', [86, 46, 46]],
  ['regular', 'dark', 56, 'f0f0f0', [250, 250, 250]],
];

test('a uniform backdrop gets the colour that the simulator shows', () => {
  for (const [variant, scheme, side, hex, expected] of fields) {
    const backdrop = rgb(hex);
    const out = colour({ variant, scheme, side, average: luma(backdrop) }, backdrop, backdrop);
    out.forEach((channel, index) => {
      const error = channel * 255 - expected[index];
      assert.ok(
        Math.abs(error) <= 5,
        `${variant} ${scheme} ${side} over ${hex}: ${error.toFixed(1)}`
      );
    });
  }
});

test('the shift follows the ramps of clear and regular glass', () => {
  for (const [variant, side, depth, expected] of [
    ['clear', 24, 2, 8.7],
    ['clear', 56, 8, 11.3],
    ['clear', 120, 4, 24],
    ['regular', 40, 4, 6.6],
    ['regular', 80, 2, 33.5],
  ]) {
    const error = shift(measures(variant, side), depth) - expected;
    assert.ok(Math.abs(error) <= 1, `${variant} ${side} at ${depth}: ${error.toFixed(2)}`);
  }
});

// Depth below the edge of a circular corner, with the sink of the system's outline.
function depth(box, place) {
  const [x, y] = [
    Math.abs(place.x) - box.width / 2 + box.radius,
    Math.abs(place.y) - box.height / 2 + box.radius,
  ];
  const [right, down] = [Math.max(x, 0), Math.max(y, 0)];
  const length = Math.hypot(right, down);
  const inward = length ? { x: right / length, y: down / length } : { x: +(x >= y), y: +(x < y) };
  return box.radius - length - Math.min(Math.max(x, y), 0) - sink(box, place, inward);
}

test('a capsule has the outline of the system', () => {
  // The upper outline of Apple's 91 x 50.33 button: distance from its end, distance from its top.
  // A half circle lies 0.42, 0.40 and 0.25 points higher at these places.
  const box = { width: 91, height: 50.33, radius: 25.165 };
  for (const [end, top] of [
    [23.15, 0.5],
    [20.51, 0.83],
    [17.32, 1.5],
    [29.2, 0.17],
    [12.41, 3.5],
  ]) {
    const error = depth(box, { x: end - box.width / 2, y: top - box.height / 2 });
    assert.ok(Math.abs(error) <= 0.05, `${end} from the end: ${error.toFixed(3)} pt`);
  }
});

test('the outline does not jump when a shape changes its size or its radius', () => {
  // Depth of 40 places along the upper and the left side of the corner.
  const outline = (box) =>
    Array.from({ length: 40 }, (_, step) => [
      sink(box, { x: step - box.width / 2, y: 0 }, { x: 0, y: 1 }),
      sink(box, { x: 0, y: step - box.height / 2 }, { x: 1, y: 0 }),
    ]).flat();
  const change = (from, to) => {
    const next = outline(to);
    return Math.max(...outline(from).map((value, index) => Math.abs(value - next[index])));
  };
  const capsule = { width: 91, height: 50, radius: 25 };
  // Steps of one device pixel at scale 3, down to a circle and to square corners. A switch between
  // "capsule" and "box" would jump by 0.4 pt.
  for (let step = 0; step < 75; step += 1) {
    const radius = capsule.radius - step / 3;
    assert.ok(change({ ...capsule, radius }, { ...capsule, radius: radius - 1 / 3 }) < 0.05);
    const width = capsule.width - step / 2;
    assert.ok(change({ ...capsule, width }, { ...capsule, width: width - 1 / 3 }) < 0.05);
  }
  assert.equal(Math.max(...outline({ width: 50, height: 50, radius: 25 })), 0);
  assert.equal(Math.max(...outline({ width: 91, height: 50, radius: 0 })), 0);
});

test('only small glass turns, and only past its limit', () => {
  assert.equal(turns('light', 56, 0x30 / 255), true);
  assert.equal(turns('light', 56, 0x40 / 255), false);
  assert.equal(turns('dark', 56, 0xe0 / 255), false);
  assert.equal(turns('dark', 56, 0xf0 / 255), true);
  assert.equal(turns('light', 120, 0), false);
});

test('large regular glass also pulls towards the centre, small and clear glass do not', () => {
  const place = { x: 85, y: -57.5 };
  const down = { x: 0, y: 1 };
  const at = (variant, height) =>
    direction(variant, down, { x: 85, y: 2.5 - height / 2 }, { width: 240, height });
  assert.deepEqual(at('clear', 120), down);
  assert.deepEqual(at('regular', 56), down);
  // Read from the red wave of `waves-regular-dark-2`, 2.5 pt below the top edge.
  const sideways = -direction('regular', down, place, { width: 240, height: 120 }).x;
  assert.ok(Math.abs(sideways * shift(measures('regular', 120), 2.5) - 9.3) <= 1.5);
});

test('the rim keeps the hue of the backdrop', () => {
  // First pixel row of `waves-clear-light-2` and the colour that the glass has there without its rim.
  // A plain blend to white misses these by up to 84 levels; the rim is still the least exact term.
  const strength = rim(120, 1 / 6, { x: 0, y: -1 });
  for (const [base, expected] of [
    [
      [51, 183, 80],
      [82, 230, 119],
    ],
    [
      [249, 183, 247],
      [255, 210, 254],
    ],
    [
      [104, 183, 48],
      [144, 230, 71],
    ],
  ])
    withRim(
      'light',
      base.map((level) => level / 255),
      strength
    ).forEach((channel, index) => {
      const error = channel * 255 - expected[index];
      assert.ok(Math.abs(error) <= 20, `${base} channel ${index}: ${error.toFixed(1)}`);
    });
});
