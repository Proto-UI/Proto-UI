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
  if (variant === 'frosted') {
    const [blur, down] = [3 * k['frosted-shadow-blur'], k['frosted-shadow-down']];
    return {
      zone: 0,
      reach: 0,
      blur: k['blur-frosted'],
      wideBlur: k['wide-blur'] * side,
      outside: { top: blur - down, side: blur, bottom: blur + down },
    };
  }
  return {
    zone: Math.min(k['lens-zone-max'], k[`lens-zone-${variant}`] * side),
    reach: Math.min(k['lens-reach-max'], k[`lens-reach-${variant}`] * side),
    blur:
      variant !== 'regular'
        ? k[`blur-${variant}`]
        : mix(
            k['blur-regular-small'],
            k['blur-regular-large'],
            between(side, k['blur-side-small'], k['blur-side-large'])
          ),
    wideBlur: variant !== 'regular' ? 0 : k['wide-blur'] * side,
    /** Space that the shadow paints outside the shape. */
    outside:
      variant !== 'regular'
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

/** How far inside, along the inward direction, the blurred backdrop is read at `depth` below the edge. */
export function shift({ zone, reach }, depth) {
  if (!reach) return 0;
  const near = clamp(1 - depth / zone);
  return reach * (1 - Math.sqrt(1 - near * near));
}

/**
 * Unit direction of that shift. `inward` is the unit direction inward from the
 * edge, `place` the distance from the centre of the shape, `size` its width and height.
 */
export function direction(variant, inward, place, size) {
  if (variant !== 'regular' || Math.min(size.width, size.height) < k['turn-side']) return inward;
  const x = inward.x - (k['lens-pull'] * place.x) / (size.width / 2);
  const y = inward.y - (k['lens-pull'] * place.y) / (size.height / 2);
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

/** Depth below the edge of a rounded box and the unit direction inward from there. */
export function edge({ width, height, radius }, { x, y }) {
  const across = Math.abs(x) - (width / 2 - radius);
  const down = Math.abs(y) - (height / 2 - radius);
  const [toX, toY] = [x < 0 ? 1 : -1, y < 0 ? 1 : -1];
  if (across > 0 && down > 0) {
    const length = Math.hypot(across, down);
    return { depth: radius - length, x: (toX * across) / length, y: (toY * down) / length };
  }
  return across > down
    ? { depth: radius - across, x: toX, y: 0 }
    : { depth: radius - down, x: 0, y: toY };
}

/** A blurred rounded box as a formula, from 0 to 1: a soft step over the depth, moved where the edge is round. */
export function softBox(size, { x, y }, sigma, down) {
  const across = Math.max(Math.abs(x) - (size.width / 2 - size.radius), 0);
  const along = Math.max(Math.abs(y - down) - (size.height / 2 - size.radius), 0);
  const length = Math.hypot(across, along);
  const depth =
    size.radius - length - (across > 0 ? (sigma * sigma) / (2 * Math.max(length, sigma)) : 0);
  return 1 / (1 + Math.exp((-1.7 * depth) / sigma));
}

/** The measured outline changes depth without rotating the normal. */
export function lensEdge(size, place) {
  const { depth, ...inward } = edge(size, place);
  return { depth: depth - sink(size, place, inward), ...inward };
}

/** The colour of seven rays, from -3 to 3: red mostly from one end, blue from the other, green from the middle. */
function sevenRays(read) {
  const total = [0, 0, 0];
  for (let ray = -3; ray <= 3; ray++) {
    const [red, green, blue] = read(ray);
    total[0] += k[`lens-thin-red-${4 + ray}`] * red;
    total[1] += k[`lens-thin-green-${4 - Math.abs(ray)}`] * green;
    total[2] += k[`lens-thin-red-${4 - ray}`] * blue;
  }
  return total;
}

/**
 * The lens: glass of a control under a finger. The backdrop stays sharp and is bent only at the edge,
 * where red and blue part. `sharp` and `soft` give the backdrop and its blur at a place, which counts
 * from the centre of the shape. `view` is how many times as far it reads across and down, which makes
 * the backdrop look smaller. The look is the same in both schemes, and the rim is part of it. A
 * `thin` lens bends in a narrower band, adds no haze and has the rim of clear glass. It parts the
 * light into seven rays, whose shares give red, green and blue, where the thick lens has three. `out`
 * is how far a thin lens has come out of its fill: at 0 it shows the backdrop as it is.
 */
export function lens(size, place, sharp, soft, { view = [1, 1], thin = false, out = 1 } = {}) {
  const side = Math.min(size.width, size.height);
  const grown = clamp(
    (side - k['lens-thin-side-a']) / (k['lens-thin-side-b'] - k['lens-thin-side-a'])
  );
  const ofThin = (name) => mix(k[`lens-thin-${name}-a`], k[`lens-thin-${name}-b`], grown);
  const sizes = thin ? { zone: ofThin('zone'), reach: ofThin('reach') } : measures('lens', side);
  const [lift, ofLuma, ofChroma] = thin
    ? [k['lens-thin-lift'], k['lens-thin-gain'], k['lens-thin-gain']]
    : [k['lens-lift'], k['lens-luma'], k['lens-chroma']];
  const { depth, ...inward } = lensEdge(size, place);
  const inside = Math.max(depth, 0);
  const band = clamp(1 - inside / sizes.zone);
  const split = k['lens-split'] * band ** k['lens-split-fall'];
  const apart = clamp(2 - (2 * inside) / ofThin('split-fade'));
  const [across, along] = thin
    ? [out * apart * ofThin('split-across'), out * apart * ofThin('split-along')]
    : [(split * size.width) / size.height, (split * size.height) / size.width];
  const from = (part) => {
    const at = { x: place.x + part * across * place.y, y: place.y + part * along * place.x };
    const { depth: below, ...to } = lensEdge(size, at);
    const way = shift(sizes, Math.max(below, 0)) * out;
    return [
      (at.x * mix(1, k['lens-zoom'], out) + to.x * way) * view[0],
      (at.y + to.y * way) * view[1],
    ];
  };
  const [x, y] = from(0);
  const behind = soft(x, y);
  const detail = sharp(x - (k['lens-zoom'] - 1) * place.x * view[0], y);
  const softness = clamp(k['lens-soft'] * (1 - inside / (k['lens-soft-zone'] * side)));
  // One sharp ray across the centre prevents spurious colour on fine lines.
  // At the rim, include both ends of each channel footprint around its soft sample.
  const few = [1, 0, -1].map((part, channel) => {
    const middle = part ? soft(...from(part))[channel] : behind[channel];
    const outer = part ? sharp(...from(2 * part))[channel] : detail[channel];
    const fringe = mix(middle, (detail[channel] + outer) / 2, band / 2);
    return mix(detail[channel], fringe, softness);
  });
  const local = thin ? sevenRays((ray) => sharp(...from(ray))) : few;
  const near = luma(local);
  const dim =
    1 -
    (thin ? ofThin('inner') : k['lens-inner']) *
      (1 - softBox(size, place, k['lens-inner-blur'] * side, k['lens-inner-down'] * side));
  let glass = local.map(
    (channel) => clamp(lift + ofLuma * near + ofChroma * (channel - near)) * dim
  );
  if (thin) {
    glass = glass.map((channel, index) => mix(local[index], channel, out));
    return withRim({ variant: 'clear' }, glass, { local: glass }, out * rim(inside, inward));
  }
  const turn = (k['rim-angle'] * Math.PI) / 180;
  const facing = -(inward.x * Math.cos(turn) + inward.y * Math.sin(turn));
  for (const [name, faces] of [
    ['dark', -facing],
    ['light', facing + k['lens-rim-shift']],
  ]) {
    const of = (part) => k[`lens-rim-${name}${part}`];
    const strength = clamp(clamp(faces) * clamp(1 - inside / of('-width')) * of(''));
    const tone = of('-lift') + of('-luma') * luma(behind);
    glass = glass.map((channel, index) => {
      const light = tone + of('-gain') * behind[index];
      return mix(channel, name === 'light' ? clamp(light) : light, strength);
    });
  }
  return glass.map((channel) => clamp(channel));
}

/** Whether small glass has the look of the other scheme. `average` is the mean luma of the backdrop under the shape, widened on all sides by `small-margin`. */
export function turns(scheme, side, average) {
  if (side >= k['turn-side']) return false;
  return scheme === 'light' ? average < k['turn-light'] : average >= k['turn-dark'];
}

/**
 * Colour inside the shape, before the rim. `local` is the blurred backdrop at
 * the shifted place, `wide` the wide average at the place itself. Frosted glass has the tone of
 * large glass at every size and never turns.
 */
export function colour({ variant, scheme, side, average }, local, wide) {
  if (variant === 'clear')
    return local.map((channel) => clamp(k['clear-lift'] + k['clear-gain'] * channel));
  const near = luma(local);
  if (variant !== 'frosted' && side < k['turn-side']) {
    const look = turns(scheme, side, average) === (scheme === 'light') ? 'dark' : 'light';
    const gain =
      look === 'light' ? k['small-luma-light'] : k['small-luma-dark-black'] * (1 - average);
    const tone = table(`small-tone-${look}`, average) + gain * (near - average);
    const chroma = k[`small-chroma-${look}`] + k[`small-chroma-slope-${look}`] * average;
    return local.map((channel) => clamp(tone + chroma * (channel - near)));
  }
  const share = between(side, k['large-side-a'], k['large-side-b']);
  const sized = (name) =>
    mix(k[`large-${name}-${scheme}-a`], k[`large-${name}-${scheme}-b`], share);
  const far = luma(wide);
  const tone =
    sized('lift') + sized('luma') * near + sized('bend') * near * near + sized('wide-luma') * far;
  const [chroma, around] = [sized('chroma'), sized('wide-chroma')];
  return local.map((channel, index) =>
    clamp(tone + chroma * (channel - near) + around * (wide[index] - far))
  );
}

/**
 * Opaque fill of tinted regular glass at rest. `average` is the mean luma of the backdrop, taken as
 * for `turns`. In the dark look it is the tint itself. Small light glass reaches that by a fade and
 * not at the turn, so that a page that scrolls below shows no step.
 */
export function tintFill({ scheme, side, average }, tint) {
  if (scheme === 'dark') return tint;
  const most = Math.max(...tint);
  const saturation = most ? 1 - Math.min(...tint) / most : 0;
  const shade = k['tint-shade-light'] * clamp(k['tint-shade-chroma'] * saturation);
  const small = side < k['turn-side'];
  const fade = small ? between(average, k['tint-shade-small-from'], k['tint-shade-small-to']) : 1;
  return tint.map((channel) => channel * (1 - shade * fade * (1 - average)));
}

/**
 * Strength of the rim, the same for every glass, fill and size. `normal` is the unit direction out
 * of the shape, `angle` the axis of the light in degrees. Nothing else at rest depends on the light.
 */
export function rim(depth, normal, angle = k['rim-angle']) {
  if (depth < 0 || depth >= k['rim-width']) return 0;
  const turn = (angle * Math.PI) / 180;
  const facing = Math.abs(normal.x * Math.cos(turn) + normal.y * Math.sin(turn));
  return (k['rim-across'] + k['rim-along'] * facing) * (1 - k['rim-slope'] * depth);
}

/** How far out from the pixel, along the normal, the rim of regular glass reads the blurred backdrop. */
export function outsideShift(side) {
  return side < k['turn-side'] ? k['rim-outside-small'] * side : k['rim-outside-large'];
}

/** The light over a colour that nothing shines through: the colour lifted, its hue made stronger. */
const lit = (name, from) => {
  const tone = k[`rim-${name}-lift`] + k[`rim-${name}-luma`] * luma(from);
  return from.map((channel) => tone + k[`rim-${name}-gain`] * channel);
};

/**
 * Lays the light of the rim over `colour`, which keeps its hue. `look` is the scheme after a turn.
 * Clear glass takes the light from `local`, the backdrop that it reads there; regular glass from its
 * own colour and from `outside`, the blurred backdrop at `outsideShift`; an opaque fill, `tinted`,
 * from the fill alone. The light may fall below 0: only the result is clamped there.
 */
export function withRim({ variant, look }, colour, { local, outside }, strength) {
  let light;
  if (variant === 'clear') light = lit('clear', local);
  else if (variant === 'tinted') light = lit(look === 'dark' ? 'tint-dark' : 'clear', colour);
  else {
    const of = (name) => k[`rim-${look}-${name}`];
    const [near, far] = [luma(colour), luma(outside)];
    const tone = of('lift') + (look === 'dark' ? of('luma') * near : 0);
    light = colour.map(
      (channel, index) =>
        tone + of('chroma') * (channel - near) + of('outside') * (outside[index] - far)
    );
  }
  return colour.map((channel, index) => clamp(mix(channel, Math.min(light[index], 1), strength)));
}

/** Frosted glass has no light from one side: the outermost pt is one even line of its own colour. */
export function withLine(look, colour, depth) {
  if (depth >= k['rim-width']) return colour;
  const of = (name) => k[`frosted-rim-${look}-${name}`];
  const near = luma(colour);
  const tone = of('lift') + of('luma') * near;
  return colour.map((channel) => clamp(tone + of('chroma') * (channel - near)));
}

/**
 * Backdrop outside frosted glass. `cover` is the shape moved down and blurred, `line` how much of the
 * pixel lies within 1 pt of the edge.
 */
export function frostedShadow(look, backdrop, cover, line) {
  const rest = (1 - k[`frosted-shadow-${look}`] * cover) * (1 - k[`frosted-line-${look}`] * line);
  return backdrop.map((channel) => channel * rest);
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
