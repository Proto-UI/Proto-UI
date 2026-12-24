import assert from 'node:assert/strict';
import test from 'node:test';
import { colour, measures, shift, turns } from './optics.mjs';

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

test('only small glass turns, and only past its limit', () => {
  assert.equal(turns('light', 56, 0x30 / 255), true);
  assert.equal(turns('light', 56, 0x40 / 255), false);
  assert.equal(turns('dark', 56, 0xe0 / 255), false);
  assert.equal(turns('dark', 56, 0xf0 / 255), true);
  assert.equal(turns('light', 120, 0), false);
});
