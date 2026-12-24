/**
 * The formulas of the glass at rest, for one pixel. They read `optics.json` and
 * are the definition that every executor follows. Lengths are logical pixels,
 * colours are sRGB-encoded channels from 0 to 1.
 */
import { readFileSync } from 'node:fs';

export const optics = JSON.parse(readFileSync(new URL('./optics.json', import.meta.url), 'utf8'));
const k = Object.fromEntries(
  Object.entries(optics.constants).map(([name, [value]]) => [name, value])
);

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const between = (value, from, to) => clamp((value - from) / (to - from));
const mix = (from, to, share) => from + (to - from) * share;
const luma = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;

function table(name, position) {
  const { values } = optics.tables[name];
  const place = clamp(position) * (values.length - 1);
  const index = Math.min(Math.floor(place), values.length - 2);
  return mix(values[index], values[index + 1], place - index);
}

/** Everything that depends only on the variant and the shorter side. */
export function measures(variant, side) {
  return {
    zone: Math.min(k['lens-zone-max'], k[`lens-zone-${variant}`] * side),
    reach: Math.min(k['lens-reach-max'], k[`lens-reach-${variant}`] * side),
    blur:
      variant === 'clear'
        ? k['blur-clear']
        : mix(
            k['blur-regular-small'],
            k['blur-regular-large'],
            between(side, k['blur-side-small'], k['blur-side-large'])
          ),
    wideBlur: variant === 'clear' ? 0 : k['wide-blur'] * side,
    /** Space that the shadow paints outside the shape. */
    outside:
      variant === 'clear'
        ? { top: 0, side: 0, bottom: 0 }
        : {
            top: k['shadow-grow'] + 3 * k['shadow-blur'] - k['shadow-down'],
            side: k['shadow-grow'] + 3 * k['shadow-blur'],
            bottom: k['shadow-grow'] + 3 * k['shadow-blur'] + k['shadow-down'],
          },
  };
}

/**
 * What to subtract from the depth below a circular corner, so that a rounded rectangle
 * gets the outline of the system. Each side of a corner sinks as far as its own length
 * has room for it. A capsule therefore sinks along its long sides only, and a circle not
 * at all, without a jump between them. `place` is the distance from the centre, `inward`
 * the unit direction inward from the edge of the circular corner.
 */
export function sink({ width, height, radius }, place, inward) {
  if (radius <= 0) return 0;
  const reach = k['corner-sink-at'] + k['corner-sink-width'];
  const along = (length, position, across) => {
    const room = between(length / (2 * radius), 1, reach);
    const end = (length / 2 - Math.abs(position)) / radius;
    const near = clamp(1 - ((end - k['corner-sink-at']) / k['corner-sink-width']) ** 2);
    return room * near * near * Math.abs(across);
  };
  return (
    k['corner-sink'] * radius * (along(width, place.x, inward.y) + along(height, place.y, inward.x))
  );
}

/** Depth below the edge of a box with circular corners, and the unit direction inward. */
function round({ width, height }, radius, place) {
  const x = Math.abs(place.x) - width / 2 + radius;
  const y = Math.abs(place.y) - height / 2 + radius;
  const [right, down] = [place.x < 0 ? 1 : -1, place.y < 0 ? 1 : -1];
  if (x > 0 && y > 0) {
    const length = Math.hypot(x, y);
    return { depth: radius - length, inward: { x: (right * x) / length, y: (down * y) / length } };
  }
  return x > y
    ? { depth: radius - x, inward: { x: right, y: 0 } }
    : { depth: radius - y, inward: { x: 0, y: down } };
}

/**
 * Depth below the outline of the system, and the unit direction inward that the lens and the rim
 * take. `place` is the distance from the centre. A corner that leaves a straight side on both of
 * its sides turns the direction over a longer way than its circle.
 */
export function edge(box, place) {
  const { depth, inward } = round(box, box.radius, place);
  const half = Math.min(box.width, box.height) / 2;
  return {
    depth: depth - sink(box, place, inward),
    inward:
      box.radius < half
        ? round(box, Math.min(half, k['lens-continuous-corner'] * box.radius), place).inward
        : inward,
  };
}

/** How far inside, along the inward direction, the blurred backdrop is read at `depth` below the edge. */
export function shift({ zone, reach }, depth) {
  const near = clamp(1 - depth / zone);
  return reach * (1 - Math.sqrt(1 - near * near));
}

/**
 * Unit direction of that shift. `inward` is the unit direction inward from the
 * edge, `place` the distance from the centre of the shape, `size` its width and height.
 */
export function direction(variant, inward, place, size) {
  if (variant === 'clear' || Math.min(size.width, size.height) < k['turn-side']) return inward;
  const x = inward.x - (k['lens-pull'] * place.x) / (size.width / 2);
  const y = inward.y - (k['lens-pull'] * place.y) / (size.height / 2);
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

/** Whether small glass has the look of the other scheme. `average` is the mean luma of the backdrop under the shape, widened on all sides by `small-margin`. */
export function turns(scheme, side, average) {
  if (side >= k['turn-side']) return false;
  return scheme === 'light' ? average < k['turn-light'] : average >= k['turn-dark'];
}

/**
 * Colour inside the shape, before the rim. `local` is the blurred backdrop at
 * the shifted place, `wide` the wide average at the place itself.
 */
export function colour({ variant, scheme, side, average }, local, wide) {
  if (variant === 'clear')
    return local.map((channel) => clamp(k['clear-lift'] + k['clear-gain'] * channel));
  const near = luma(local);
  if (side < k['turn-side']) {
    const look = turns(scheme, side, average) === (scheme === 'light') ? 'dark' : 'light';
    const tone = table(`small-tone-${look}`, average) + k[`small-luma-${look}`] * (near - average);
    const chroma = k[`small-chroma-${look}`] + k[`small-chroma-slope-${look}`] * average;
    return local.map((channel) => clamp(tone + chroma * (channel - near)));
  }
  const share = between(side, k['large-side-a'], k['large-side-b']);
  const sized = (name) =>
    mix(k[`large-${name}-${scheme}-a`], k[`large-${name}-${scheme}-b`], share);
  const far = luma(wide);
  const tone =
    sized('lift') + sized('luma') * near + sized('bend') * near * near + sized('wide-luma') * far;
  return local.map((channel, index) =>
    clamp(
      tone +
        k[`large-chroma-${scheme}`] * (channel - near) +
        k[`large-wide-chroma-${scheme}`] * (wide[index] - far)
    )
  );
}

/** Rim strength; `normal` is the unit direction out of the shape. */
export function rim(side, depth, normal) {
  if (depth < 0 || depth >= k['rim-width']) return 0;
  const strength = mix(
    k['rim-small'],
    k['rim-large'],
    between(side, k['rim-side-small'], k['rim-side-large'])
  );
  const facing = Math.abs(normal.x + normal.y) * Math.SQRT1_2;
  return strength * (k['rim-across'] + k['rim-along'] * facing) * (1 - k['rim-slope'] * depth);
}

/** Adds the rim to a colour of the glass. `look` is the scheme after a turn; clear glass is always `light`. */
export function withRim(look, colour, strength) {
  const peak = Math.max(...colour);
  const tone = luma(colour);
  const rest = 1 - k['rim-light-peak'] - k['rim-light-luma'];
  return colour.map((channel) =>
    clamp(
      channel +
        strength *
          (look === 'dark'
            ? k['rim-dark-lift'] +
              k['rim-dark-gain'] * channel +
              k['rim-dark-peak'] * peak +
              k['rim-dark-luma'] * tone
            : 1 - k['rim-light-peak'] * peak - k['rim-light-luma'] * tone - rest * channel)
    )
  );
}

/**
 * Rim of tinted glass. At rest its fill is the tint itself, without a look at the backdrop; the
 * page moves it by 1 or 2 levels in light and up to 11 in dark, which is left out.
 */
export function withTintRim(look, tint, strength) {
  const tone =
    k['tint-rim-red'] * tint[0] + k['tint-rim-green'] * tint[1] + k['tint-rim-blue'] * tint[2];
  const gain = k['tint-rim-light-gain'];
  return tint.map((channel) =>
    clamp(
      channel +
        strength *
          (look === 'dark'
            ? k['tint-rim-dark-lift'] +
              k['tint-rim-dark-gain'] * channel +
              k['tint-rim-dark-tone'] * tone
            : 1 + gain * channel - (1 + gain) * tone)
    )
  );
}

/** How much black small glass lays over the backdrop under full shadow. */
export function smallShadow(look, average) {
  if (look === 'dark') return k['shadow-small-dark'];
  const [from, to] = [k['shadow-small-light-from'], k['shadow-small-light-to']];
  if (average > to) return k['shadow-small-light-white'];
  return mix(k['shadow-small-light'], k['shadow-small-light-high'], between(average, from, to));
}

/**
 * Backdrop outside the shape, tinted glass included. `cover` is the shape with `shadow-grow` added
 * on every side, moved down and blurred, from 0 to 1. Small glass needs no `wide`.
 */
export function shadow({ look, side, average }, backdrop, wide, cover) {
  if (side < k['turn-side']) {
    const black = smallShadow(look, average) * cover;
    return backdrop.map((channel) => channel * (1 - black));
  }
  return backdrop.map((channel, index) =>
    clamp(
      channel * (1 - k[`shadow-cover-${look}`] * cover) +
        k[`shadow-wide-${look}`] * cover * wide[index]
    )
  );
}

/** Lowest and highest channel and luma of `colour` over every backdrop, in steps of 1/8. */
export function ranges() {
  const steps = Array.from({ length: 9 }, (_, index) => index / 8);
  const cube = steps.flatMap((red) =>
    steps.flatMap((green) => steps.map((blue) => [red, green, blue]))
  );
  const corners = cube.filter((entry) => entry.every((channel) => channel === 0 || channel === 1));
  const result = {};
  const cover = (name, inputs, far) => {
    const range = { channel: [1, 0], luma: [1, 0] };
    for (const input of inputs)
      for (const local of cube)
        for (const wide of far) {
          const out = colour(input, local, wide);
          const add = (span, value) => {
            span[0] = Math.min(span[0], value);
            span[1] = Math.max(span[1], value);
          };
          out.forEach((channel) => add(range.channel, channel));
          add(range.luma, luma(out));
        }
    result[name] = range;
  };
  cover('clear', [{ variant: 'clear' }], [[0, 0, 0]]);
  for (const scheme of ['light', 'dark']) {
    const at = (side) => ({ variant: 'regular', scheme, side });
    cover(`regular-large-${scheme}`, [at(k['large-side-a']), at(k['large-side-b'])], corners);
    const averages = Array.from({ length: 101 }, (_, index) => ({
      ...at(56),
      average: index / 100,
    }));
    const turned = averages.map((input) => turns(scheme, 56, input.average));
    cover(
      `regular-small-${scheme}`,
      averages.filter((_, index) => !turned[index]),
      [[0, 0, 0]]
    );
    cover(
      `regular-small-${scheme}-turned`,
      averages.filter((_, index) => turned[index]),
      [[0, 0, 0]]
    );
  }
  return result;
}
