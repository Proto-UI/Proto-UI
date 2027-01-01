import assert from 'node:assert/strict';
import test from 'node:test';
import {
  colour,
  direction,
  lens,
  measures,
  rim,
  shift,
  sink,
  tintFill,
  turns,
  withRim,
} from './optics.mjs';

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
  // Between the two greys on either side of the limit, and still light.
  ['regular', 'light', 56, 'ff0000', [248, 149, 149]],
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

test('a capsule has the outline of the system and never jumps while it changes', () => {
  const capsule = { width: 91, height: 50, radius: 25 };
  // Along the top straight side, midway between the corner circle and the centre, a capsule lies
  // below a half circle by up to 1.62 % of its radius.
  const at = { x: 0, y: 0 };
  assert.ok(sink(capsule, at, { x: 0, y: 1 }) < 0.02 * capsule.radius);
  // A circle and a square-cornered box sink nowhere.
  assert.equal(sink({ width: 50, height: 50, radius: 25 }, { x: 20, y: 0 }, { x: 0, y: 1 }), 0);
  assert.equal(sink({ ...capsule, radius: 0 }, at, { x: 0, y: 1 }), 0);
  // Steps of 1/3 pt along a growing capsule move the outline by less than 0.05 pt.
  const outline = (box) =>
    Array.from({ length: 40 }, (_, step) =>
      sink(box, { x: step - box.width / 2, y: 0 }, { x: 0, y: 1 })
    );
  for (let width = 91; width <= 160; width++) {
    const from = outline({ ...capsule, width });
    const to = outline({ ...capsule, width: width - 1 / 3 });
    assert.ok(Math.max(...from.map((v, i) => Math.abs(v - to[i]))) < 0.05);
  }
});

// Places over a dark and a bright part of one backdrop: average luma, local luma, luma of the glass.
test('small dark glass keeps the contrast of the backdrop as the simulator does', () => {
  for (const [picture, average, near, expected] of [
    ['ramp-x 240x50', 127.6, 39, 61.5],
    ['ramp-x 240x50', 127.6, 200, 113.3],
    ['waves 240x50', 123, 94, 76.7],
    ['waves 240x50', 123, 217, 118],
    ['edge-x 91x50', 178, 0, 67],
    ['edge-x 240x50', 216, 0, 86.7],
  ]) {
    const grey = Array(3).fill(near / 255);
    const glass = { variant: 'regular', scheme: 'dark', side: 50, average: average / 255 };
    const error = luma(colour(glass, grey, grey)) * 255 - expected;
    assert.ok(Math.abs(error) <= 4, `${picture} over ${near}: ${error.toFixed(1)}`);
  }
});

// The held knob of the slider, 57.5 x 37, in the middle of its frames over one colour, light and dark.
test('the lens has the colours of the knob under a finger', () => {
  const size = { width: 57.47, height: 37.04, radius: 18.52 };
  for (const [hex, places] of [
    ['ffffff', [247, 219]],
    ['808080', [136, 121]],
    ['404040', [81, 72]],
    ['000000', [25, 22]],
  ]) {
    const read = () => rgb(hex);
    // The middle, and a place 1.5 below the upper edge, where the light inside is lost.
    [0, -17].forEach((y, index) => {
      const [red] = lens(size, { x: 0, y }, read, read);
      const error = red * 255 - places[index];
      assert.ok(Math.abs(error) <= 3, `${hex} at ${y}: ${error.toFixed(1)}`);
    });
  }
  // The middle shows what lies there. At the edge the lens reads far inwards, over a ramp of 1 per 58.
  const ramp = (x) => Array(3).fill(x / 58 + 0.5);
  const at = (x) => lens(size, { x, y: 0 }, ramp, ramp)[1];
  const plain = (x) => 0.098 + 0.87 * (x / 58 + 0.5);
  assert.ok(Math.abs(at(0) - plain(0)) < 0.01);
  assert.ok(at(-27) > plain(-27) + 0.05, `${at(-27)} ${plain(-27)}`);
});

// The held segment of a segmented control, 121 x 44, over a white page and its grey track.
test('a thin lens has the colours of the held segment, and no dark side', () => {
  const size = { width: 121, height: 44, radius: 22 };
  const over = (hex, y) => {
    const read = () => rgb(hex);
    return lens(size, { x: 0, y }, read, read, { thin: true })[0] * 255;
  };
  for (const [hex, y, level] of [
    ['fdfdfd', -19, 229],
    ['fdfdfd', 17, 245],
    ['ebebeb', 0, 230],
  ])
    assert.ok(Math.abs(over(hex, y) - level) <= 4, `${hex} at ${y}: ${over(hex, y).toFixed(1)}`);
  assert.ok(over('fdfdfd', -21.8) > 215, `${over('fdfdfd', -21.8)}`);
});

test('only small glass turns, and only past its limit', () => {
  assert.equal(turns('light', 56, 0x30 / 255), true);
  assert.equal(turns('light', 56, 0x40 / 255), false);
  assert.equal(turns('dark', 56, 0xe0 / 255), false);
  assert.equal(turns('dark', 56, 0xf0 / 255), true);
  assert.equal(turns('light', 65, 0), true);
  assert.equal(turns('light', 67, 0), false);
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

test('the rim keeps the hue of the glass and of what lies outside', () => {
  // First pixel row in the middle of a long side, from `waves-clear-light-2`, `waves-regular-light-1`
  // and `waves-regular-dark-2`: the glass without its rim, what `withRim` reads, and Apple's colour.
  // A blend to white misses these by up to 100 levels.
  const strength = rim(1 / 6, { x: 0, y: -1 });
  const scale = (levels) => levels.map((level) => level / 255);
  for (const [variant, look, glass, read, expected] of [
    ['clear', 'light', [49, 183, 84], [29, 158, 63], [80, 230, 126]],
    ['clear', 'light', [242, 183, 60], [215, 158, 40], [252, 223, 59]],
    ['clear', 'light', [52, 183, 237], [32, 158, 210], [73, 230, 250]],
    ['regular', 'light', [185, 234, 152], [80, 51, 173], [210, 243, 197]],
    ['regular', 'light', [205, 229, 211], [202, 51, 45], [244, 240, 220]],
    ['regular', 'light', [169, 235, 146], [122, 51, 225], [203, 243, 202]],
    ['regular', 'dark', [83, 60, 13], [105, 147, 145], [127, 110, 20]],
    ['regular', 'dark', [61, 63, 50], [180, 147, 222], [128, 99, 119]],
    ['regular', 'dark', [46, 64, 98], [139, 147, 76], [80, 102, 150]],
    // Prominent buttons: an opaque fill, which reads nothing.
    ['tinted', 'dark', [13, 141, 253], [0, 0, 0], [0, 212, 254]],
    ['tinted', 'dark', [255, 52, 56], [0, 0, 0], [255, 42, 51]],
    ['tinted', 'dark', [49, 198, 87], [0, 0, 0], [0, 234, 56]],
  ])
    withRim(
      { variant, look },
      scale(glass),
      { local: scale(read), outside: scale(read) },
      strength
    ).forEach((channel, index) => {
      const error = channel * 255 - expected[index];
      assert.ok(
        // Dark regular glass is the least exact: its rim turns towards the colour outside.
        Math.abs(error) <= (variant === 'regular' && look === 'dark' ? 21 : 8),
        `${variant} ${look} ${glass} channel ${index}: ${error.toFixed(1)}`
      );
    });
});

test('a tinted fill moves with the backdrop as the simulator shows', () => {
  for (const [scheme, side, level, tint, expected] of [
    ['light', 56, 12, [0, 136, 255], [0, 135, 255]],
    ['light', 50, 126, [0, 136, 255], [0, 120, 232]],
    ['light', 74, 115, [47, 206, 39], [41, 191, 34]],
    ['light', 50, 202, [255, 204, 0], [251, 201, 0]],
    ['dark', 56, 12, [0, 136, 255], [0, 135, 255]],
    ['dark', 200, 111, [201, 21, 73], [203, 22, 74]],
  ]) {
    const fill = tintFill(
      { scheme, side, average: level / 255 },
      tint.map((channel) => channel / 255)
    );
    fill.forEach((channel, index) => {
      const error = channel * 255 - expected[index];
      assert.ok(Math.abs(error) <= 6, `${scheme} ${tint} over ${level}: ${error.toFixed(1)}`);
    });
  }
});

test('a tinted fill has no step while the backdrop changes', () => {
  for (const scheme of ['light', 'dark'])
    for (const side of [50, 100])
      for (let step = 1; step <= 1000; step++) {
        const [now, before] = [step, step - 1].map((at) =>
          tintFill({ scheme, side, average: at / 1000 }, [0, 0.533, 1])
        );
        now.forEach((channel, index) => assert.ok(Math.abs(channel - before[index]) < 0.5 / 255));
      }
});

test('only the rim turns with the light', () => {
  const corner = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
  assert.equal(rim(0, corner), rim(0, corner, 45));
  assert.ok(Math.abs(rim(0, corner) - 0.995) < 1e-9);
  assert.ok(Math.abs(rim(0, corner, 135) - 0.09) < 1e-9);
});
