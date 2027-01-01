import {
  LIQUID_GLASS_FILTER as M,
  LIQUID_GLASS_OPTICS as K,
} from './liquid-glass-optics.generated';
import { glassBody, glassEdge, type GlassShape } from './glass-outline';

/** Regular or frosted glass at rest, without a fill. Lengths are CSS pixels. */
export type LiveGlassShape = GlassShape &
  Readonly<{
    /** More blur, no bend, an even line at the edge: the menus of macOS. */
    frosted?: boolean;
    dpr: number;
    scheme: 'light' | 'dark';
    /** What shows if the browser suddenly has no backdrop, such as while an ancestor fades. */
    plate: string;
  }>;

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const between = (value: number, from: number, to: number) => clamp((value - from) / (to - from));
const LUMA = [0.2126, 0.7152, 0.0722] as const;
const level = (value: number) => Math.round(255 * clamp(value));

type Paint = (x: number, y: number) => readonly [number, number, number, number];
/** A picture of the shape in device pixels, painted from the centre of the shape. */
function picture(document: Document, { width, height, dpr }: LiveGlassShape, paint: Paint): string {
  const canvas = document.createElement('canvas');
  const columns = (canvas.width = Math.max(1, Math.round(width * dpr)));
  const rows = (canvas.height = Math.max(1, Math.round(height * dpr)));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('live-glass-map-unavailable');
  const image = context.createImageData(columns, rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      image.data.set(
        paint(((column + 0.5) / columns - 0.5) * width, ((row + 0.5) / rows - 0.5) * height),
        4 * (row * columns + column)
      );
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

const list = (values: readonly number[]) => values.map((value) => +value.toFixed(5)).join(' ');
const OPAQUE = '0 0 0 1 0';
const each = (attributes: string) =>
  ['R', 'G', 'B'].map((name) => `<feFunc${name} ${attributes}/>`).join('');
/** A colour as `luma` times its luma and `chroma` times the rest, and `lift`. */
const tone = (luma: number, chroma: number, lift: number) =>
  [0, 1, 2]
    .map((line) =>
      list([
        ...LUMA.map((share, i) => share * (luma - chroma) + (i === line ? chroma : 0)),
        0,
        lift,
      ])
    )
    .join(' ') + ` ${OPAQUE}`;
const matrix = (from: string, values: string, result: string) =>
  `<feColorMatrix in="${from}" values="${values}" result="${result}"/>`;
/** A blur grows clear at the edge of the backdrop. Its colour there is still right. */
const filled = (from: string, result: string) =>
  matrix(from, '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1', result);
const table = (from: string, read: (value: number) => number, result: string) =>
  `<feComponentTransfer in="${from}" result="${result}">${each(
    `type="table" tableValues="${list(Array.from({ length: 65 }, (_, i) => clamp(read(i / 64))))}"`
  )}</feComponentTransfer>`;
/** `k1 * a * b + k2 * a + k3 * b + k4`. The sum of the four must reach 1, or the result loses alpha. */
const sum = (a: string, b: string, k: readonly number[], result: string) =>
  `<feComposite in="${a}" in2="${b}" operator="arithmetic" ${k
    .map((value, i) => `k${i + 1}="${+value.toFixed(5)}"`)
    .join(' ')} result="${result}"/>`;
/** Every step cuts at 0 and 1, so terms are added at a smaller scale and with a lift. */
const ROOM = 0.6;
const LIFT = 0.2;

function largeColour(shape: LiveGlassShape, side: number) {
  const [a, b] =
    shape.scheme === 'light' ? [M.lightLargeA, M.lightLargeB] : [M.darkLargeA, M.darkLargeB];
  const share = between(side, a.side, b.side);
  const scaled = (from: readonly number[], to: readonly number[], lift: number) =>
    [0, 5, 10]
      .map((start) =>
        list(
          [0, 1, 2, 3, 4].map((i) => {
            const value = mix(from[start + i]!, to[start + i]!, share);
            return value * ROOM + (i === 4 ? lift : 0);
          })
        )
      )
      .join(' ') + ` ${OPAQUE}`;
  const bend = mix(a.bend, b.bend, share);
  return `<feGaussianBlur in="SourceGraphic" stdDeviation="${+(K.wideBlur * side).toFixed(2)}" result="wide"/>
${filled('wide', 'wide')}
${matrix('moved', scaled(a.local, b.local, 0), 'near')}${matrix('wide', scaled(a.wide, b.wide, LIFT), 'far')}
${matrix('moved', tone(1, 0, 0), 'luma')}${table('luma', (luma) => LIFT + ROOM * bend * luma * luma, 'bent')}
${sum('near', 'far', [0, 1, 1, 0], 'both')}${sum('both', 'bent', [0, 1, 1, -2 * LIFT], 'packed')}`;
}

/** Small glass depends on the mean luma under it, which a wide blur has in the middle of the shape. */
function smallColour(document: Document, shape: LiveGlassShape) {
  const light = shape.scheme === 'light';
  const tones = light ? K.smallToneLight : K.smallToneDark;
  const read = (average: number) => {
    const place = clamp(average) * (tones.length - 1);
    const index = Math.min(Math.floor(place), tones.length - 2);
    return mix(tones[index]!, tones[index + 1]!, place - index);
  };
  const chroma = light ? K.smallChromaLight : K.smallChromaDark;
  const slope = light ? K.smallChromaSlopeLight : K.smallChromaSlopeDark;
  const gain = light ? K.smallLumaLight : K.smallLumaDarkBlack;
  // The part that the average multiplies: `slope * chroma - fall * luma`, around one half.
  const fall = light ? 0 : gain;
  const half = 0.5 / Math.max(Math.abs(slope) + fall, 0.5);
  const reach = 2 * Math.max(shape.width, shape.height);
  const centre = picture(document, { ...shape, dpr: Math.min(1, shape.dpr) }, (x, y) => [
    level(0.5 - x / reach),
    level(0.5 - y / reach),
    0,
    255,
  ]);
  const spread = [shape.width, shape.height]
    .map((length) => (length / Math.sqrt(12)).toFixed(2))
    .join(' ');
  return `<feGaussianBlur in="SourceGraphic" stdDeviation="${spread}" result="wide"/>
${filled('wide', 'wide')}
<feImage href="${centre}" x="0" y="0" width="${shape.width}" height="${shape.height}" preserveAspectRatio="none" result="centre"/>
<feDisplacementMap in="wide" in2="centre" scale="${reach}" xChannelSelector="R" yChannelSelector="G" result="mean"/>
${matrix('mean', tone(1, 0, 0), 'average')}
${table('average', (average) => LIFT + 0.2 + ROOM * (read(average) - gain * average + fall * average * average - (0.5 * average) / half), 'level')}
${matrix('moved', tone(ROOM * gain, ROOM * chroma, LIFT), 'near')}
${matrix('moved', tone(-half * fall, half * slope, 0.5), 'turned')}
${sum('average', 'turned', [1, 0, 0, 0], 'product')}
${sum('level', 'product', [0, 1, ROOM / half, 0], 'mixed')}${sum('mixed', 'near', [0, 1, 1, -2 * LIFT - 0.2], 'packed')}`;
}

/**
 * The optical model as an SVG filter for `backdrop-filter`. The browser hands it whatever lies
 * behind the part, in every frame and without a script, but cuts that at the box of the part: near
 * the edge the blurs read its mirror image. Only `glass-program.ts` sees what lies around the part.
 */
export function createLiveGlassFilter(document: Document, shape: LiveGlassShape): string {
  const { width, height, scheme, frosted } = shape;
  const part = glassBody(shape);
  const side = Math.min(part.width, part.height);
  const small = !frosted && side < K.turnSide;
  const zone = Math.min(K.lensZoneMax, K.lensZoneRegular * side);
  const reach = Math.min(K.lensReachMax, K.lensReachRegular * side);
  const blur = frosted
    ? K.blurFrosted
    : mix(K.blurRegularSmall, K.blurRegularLarge, between(side, K.blurSideSmall, K.blurSideLarge));
  const image = (href: string, result: string) =>
    `<feImage href="${href}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" result="${result}"/>`;
  const lens = (x: number, y: number) => {
    const { depth, inX, inY } = glassEdge(x, y, shape);
    const near = clamp(1 - Math.max(depth, 0) / zone);
    const share = 1 - Math.sqrt(1 - near * near);
    let [toX, toY] = [inX, inY];
    if (!small) {
      const [fromX, fromY] = [x + width / 2 - part.left, y + height / 2 - part.top];
      toX -= K.lensPull * ((2 * fromX) / part.width - 1);
      toY -= K.lensPull * ((2 * fromY) / part.height - 1);
      const length = Math.max(Math.hypot(toX, toY), 1e-6);
      [toX, toY] = [toX / length, toY / length];
    }
    return [level(0.5 + (share * toX) / 2), level(0.5 + (share * toY) / 2), 0, 255] as const;
  };
  const angle = (K.rimAngle * Math.PI) / 180;
  const rim = picture(document, shape, (x, y) => {
    const { depth, litX, litY } = glassEdge(x, y, shape);
    const inside = Math.max(depth, 0);
    if (inside >= K.rimWidth) return [0, 0, 0, 0];
    if (frosted) return [255, 255, 255, 255];
    const facing = Math.abs(litX * Math.cos(angle) + litY * Math.sin(angle));
    const strength = (K.rimAcross + K.rimAlong * facing) * (1 - K.rimSlope * inside);
    return [255, 255, 255, level(strength)];
  });
  // The box of the part cuts the glass, but not to the outline of an arrow.
  const cut = shape.arrow
    ? picture(document, shape, (x, y) => [
        255,
        255,
        255,
        level(glassEdge(x, y, shape).depth * shape.dpr + 0.5),
      ])
    : null;
  const [rimLuma, rimChroma, rimLift, outside] = frosted
    ? scheme === 'light'
      ? [K.frostedRimLightLuma, K.frostedRimLightChroma, K.frostedRimLightLift, 0]
      : [K.frostedRimDarkLuma, K.frostedRimDarkChroma, K.frostedRimDarkLift, 0]
    : scheme === 'light'
      ? [0, K.rimLightChroma, K.rimLightLift, K.rimLightOutside]
      : [K.rimDarkLuma, K.rimDarkChroma, K.rimDarkLift, K.rimDarkOutside];
  const open = `type="linear" slope="${+(1 / ROOM).toFixed(5)}"`;
  const rimRoom = 0.4;
  const body = `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur.toFixed(3)}" result="soft"/>
${
  frosted
    ? filled('soft', 'moved')
    : `${image(picture(document, shape, lens), 'lens')}<feDisplacementMap in="soft" in2="lens" scale="${(2 * reach).toFixed(3)}" xChannelSelector="R" yChannelSelector="G" result="moved"/>`
}
${small ? smallColour(document, shape) : largeColour(shape, side)}
<feComponentTransfer in="packed" result="glass">${each(open)}</feComponentTransfer>
${matrix('glass', tone(rimRoom * rimLuma, rimRoom * rimChroma, rimRoom * rimLift), 'own')}
${matrix('moved', tone(0, rimRoom * outside, LIFT), 'around')}${sum('own', 'around', [0, 1, 1, -LIFT], 'light')}
<feComponentTransfer in="light" result="light">${each(`type="linear" slope="${1 / rimRoom}"`)}</feComponentTransfer>
${image(rim, 'rim')}<feComposite in="light" in2="rim" operator="in" result="ring"/>
<feFlood flood-color="${shape.plate}" result="plate"/><feComposite in="glass" in2="SourceGraphic" operator="in" result="seen"/>
<feMerge result="whole"><feMergeNode in="plate"/><feMergeNode in="seen"/><feMergeNode in="ring"/></feMerge>${
    cut ? `${image(cut, 'cut')}<feComposite in="whole" in2="cut" operator="in"/>` : ''
  }`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${body}</filter></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}#f")`;
}
