/** The glass of one shape on the CPU, pixel by pixel, with the formulas of internal/models/liquid-glass. */
import {
  colour,
  direction,
  edge as edgeOf,
  lens,
  lensEdge,
  measures,
  optics,
  outsideShift,
  rim,
  shift,
  tintFill,
  withLine,
  withRim,
} from '../../../../../internal/models/liquid-glass/optics.mjs';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** `scene` holds RGBA bytes; the result holds three floats from 0 to 1 for each pixel. */
export function blur({ width, height, pixels }, sigma) {
  const reach = Math.ceil(3.5 * sigma);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma))
  );
  const weight = kernel.reduce((sum, value) => sum + value, 0);
  const run = (from, along, across, step, turn, stride) => {
    const to = new Float32Array(3 * width * height);
    for (let row = 0; row < across; row++)
      for (let place = 0; place < along; place++) {
        let red = 0,
          green = 0,
          blue = 0;
        for (let i = -reach; i <= reach; i++) {
          const index = stride * (row * turn + clamp(place + i, 0, along - 1) * step);
          const tap = kernel[i + reach];
          red += tap * from[index];
          green += tap * from[index + 1];
          blue += tap * from[index + 2];
        }
        const out = 3 * (row * turn + place * step);
        to[out] = red / weight;
        to[out + 1] = green / weight;
        to[out + 2] = blue / weight;
      }
    return to;
  };
  const across = run(pixels, width, height, 1, width, 4);
  const down = run(across, height, width, width, 1, 3);
  return down.map((value) => value / 255);
}

export function reference(input) {
  return renderReference(input, (sigma) => blur(input.scene, sigma));
}

/** Reuse only input-scene convolutions. Geometry, colour, and every output pixel remain independent. */
export function referenceForScene(scene) {
  const bySigma = new Map();
  // The caller owns this read-only scene for the lifetime of the reference.
  const blurred = (sigma) => {
    if (!bySigma.has(sigma)) bySigma.set(sigma, blur(scene, sigma));
    return bySigma.get(sigma);
  };
  return (frame) => renderReference({ ...frame, scene }, blurred);
}

function renderReference(
  { scene, x, y, width, height, radius, continuous, scale, scheme, variant, tint, view, thin, out },
  blurred
) {
  const side = Math.min(width, height);
  const sizes = measures(variant, side);
  const local = blurred(sizes.blur * scale);
  const wide = sizes.wideBlur ? blurred(sizes.wideBlur * scale) : local;
  const sample = (image, left, top) => {
    const column = clamp(left * scale - 0.5, 0, scene.width - 1);
    const row = clamp(top * scale - 0.5, 0, scene.height - 1);
    const [c, r] = [Math.floor(column), Math.floor(row)];
    const at = (dx, dy, channel) =>
      image[
        3 * (Math.min(r + dy, scene.height - 1) * scene.width + Math.min(c + dx, scene.width - 1)) +
          channel
      ];
    return [0, 1, 2].map((channel) => {
      const top = at(0, 0, channel) * (1 - (column - c)) + at(1, 0, channel) * (column - c);
      const low = at(0, 1, channel) * (1 - (column - c)) + at(1, 1, channel) * (column - c);
      return top * (1 - (row - r)) + low * (row - r);
    });
  };
  const outline = variant === 'lens' || continuous ? lensEdge : edgeOf;
  const edge = (left, top) => outline({ width, height, radius }, { x: left, y: top });

  const margin = optics.constants['small-margin'][0] * side;
  let [total, count] = [0, 0];
  for (let row = 0; row < scene.height; row++)
    for (let column = 0; column < scene.width; column++) {
      const { depth } = edge(
        (column + 0.5) / scale - x - width / 2,
        (row + 0.5) / scale - y - height / 2
      );
      if (depth < -margin) continue;
      const at = 4 * (row * scene.width + column);
      total +=
        0.2126 * scene.pixels[at] + 0.7152 * scene.pixels[at + 1] + 0.0722 * scene.pixels[at + 2];
      count++;
    }
  // The executor keeps the appearance of the scheme, so its small glass never turns.
  const average = total / count / 255;
  const look = variant === 'clear' ? 'light' : scheme;
  const held =
    side < optics.constants['turn-side'][0]
      ? clamp(average, optics.constants['turn-light'][0], optics.constants['turn-dark'][0] - 1e-6)
      : average;
  if (variant === 'regular' && !tint && held !== average)
    throw new Error('This backdrop would turn it');

  const sharp = scene.pixels;
  const raw =
    variant === 'lens' &&
    Float32Array.from(
      { length: 3 * scene.width * scene.height },
      (_, i) => sharp[4 * Math.floor(i / 3) + (i % 3)] / 255
    );
  const fill =
    tint && variant === 'regular' ? tintFill({ scheme, side, average }, tint) : (tint ?? null);

  const columns = Math.round(width * scale);
  const rows = Math.round(height * scale);
  const colours = new Float32Array(3 * columns * rows);
  const depths = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const [left, top] = [(column + 0.5) / scale, (row + 0.5) / scale];
      const place = { x: left - width / 2, y: top - height / 2 };
      const { depth, ...inward } = edge(place.x, place.y);
      depths[row * columns + column] = depth;
      if (variant === 'lens') {
        const at = (image) => (dx, dy) => sample(image, x + width / 2 + dx, y + height / 2 + dy);
        const seen = lens({ width, height, radius }, place, at(raw), at(local), {
          view,
          thin,
          out,
        });
        colours.set(seen, 3 * (row * columns + column));
        continue;
      }
      const inside = Math.max(0, depth);
      const to = direction(variant, inward, place, { width, height });
      const length = shift(sizes, inside);
      const near = sample(local, x + left + to.x * length, y + top + to.y * length);
      if (variant === 'frosted') {
        const glass = colour({ variant, scheme, side }, near, sample(wide, x + left, y + top));
        colours.set(withLine(scheme, glass, inside), 3 * (row * columns + column));
        continue;
      }
      const strength = rim(inside, inward);
      const away = outsideShift(side);
      const seen = {
        local: near,
        outside: sample(local, x + left - inward.x * away, y + top - inward.y * away),
      };
      const glass =
        fill ?? colour({ variant, scheme, side, average }, near, sample(wide, x + left, y + top));
      const kind = tint ? 'tinted' : variant;
      colours.set(
        withRim({ variant: kind, look }, glass, seen, strength),
        3 * (row * columns + column)
      );
    }
  return {
    columns,
    rows,
    colours,
    depths,
    average,
    wideAtCentre: sample(wide, x + width / 2, y + height / 2),
  };
}

/** Differences in levels of 255: inside, and in the outermost point that also carries the rim. */
export function difference(image, { colours, depths }) {
  const parts = { inside: [0, 0, 0], rim: [0, 0, 0] };
  depths.forEach((depth, index) => {
    if (depth < 0.5) return;
    const part = depth > 1.5 ? parts.inside : parts.rim;
    for (let channel = 0; channel < 3; channel++) {
      const error = Math.abs(image[4 * index + channel] - 255 * colours[3 * index + channel]);
      part[0] += error * error;
      part[1] = Math.max(part[1], error);
      part[2]++;
    }
  });
  const read = ([sum, most, count]) => ({
    rms: +Math.sqrt(sum / count).toFixed(2),
    most: +most.toFixed(1),
  });
  return { inside: read(parts.inside), rim: read(parts.rim) };
}
