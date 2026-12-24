import {
  LIQUID_GLASS_FILTER as MATRICES,
  LIQUID_GLASS_OPTICS as K,
} from './liquid-glass-optics.generated';

type Rgb = readonly [number, number, number];

export type LiveGlassInput = Readonly<{
  width: number;
  height: number;
  radius: number;
  /** Device pixels per CSS pixel. */
  scale: number;
  scheme: 'light' | 'dark';
  /** The opaque plate under the glass. It shows when the engine loses the backdrop. */
  fallback: Rgb;
}>;

export type LiveGlassFilter = Readonly<{
  /** Value of `backdrop-filter`. */
  filter: string;
  /** How far the layer reaches beyond the shape, on every side, for the shadow. */
  outset: number;
}>;

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const between = (value: number, from: number, to: number) => clamp((value - from) / (to - from));
const LUMA = [0.2126, 0.7152, 0.0722] as const;
/** Sums are kept below 1 until the last step, because every primitive clamps its result. */
const HEADROOM = 0.75;
/** Added to terms that can be negative, and taken away in the same sum. */
const LIFT = 0.25;

/** Depth below the edge of a rounded box with circular corners, and the direction inward. */
function edge(x: number, y: number, halfWidth: number, halfHeight: number, radius: number) {
  const fromX = Math.abs(x) - (halfWidth - radius);
  const fromY = Math.abs(y) - (halfHeight - radius);
  const signX = x < 0 ? 1 : -1;
  const signY = y < 0 ? 1 : -1;
  if (fromX > 0 && fromY > 0) {
    const length = Math.hypot(fromX, fromY);
    return {
      depth: radius - length,
      x: (signX * fromX) / length,
      y: (signY * fromY) / length,
    };
  }
  const sideways = fromX > fromY;
  return {
    depth: radius - Math.max(fromX, fromY),
    x: sideways ? signX : 0,
    y: sideways ? 0 : signY,
  };
}

/** Four channels per pixel, from 0 to 255, for a point relative to the centre of the shape. */
type Paint = (x: number, y: number) => readonly [number, number, number, number];

function picture(document: Document, width: number, height: number, scale: number, paint: Paint) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Live glass needs a 2D canvas');
  const image = context.createImageData(canvas.width, canvas.height);
  for (let row = 0; row < canvas.height; row++)
    for (let column = 0; column < canvas.width; column++)
      image.data.set(
        paint((column + 0.5) / scale - width / 2, (row + 0.5) / scale - height / 2),
        4 * (row * canvas.width + column)
      );
  context.putImageData(image, 0, 0);
  return canvas;
}

const level = (value: number) => Math.round(255 * clamp(value));
const row = (values: readonly number[]) => values.map((value) => +value.toFixed(5)).join(' ');
const OPAQUE = '0 0 0 1 0';
/** A blur loses alpha near the edge of the layer. The colour of what it saw stays right. */
const SOLID = '<feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1" result="wide"/>';
const channels = (attributes: string) =>
  ['R', 'G', 'B'].map((name) => `<feFunc${name} ${attributes}/>`).join('');
/** `luma` and `chroma` are the gains of the two parts of a colour, `lift` a constant. */
const matrix = (luma: number, chroma: number, lift: number) =>
  [0, 1, 2]
    .map((line) =>
      row([...LUMA.map((share, i) => share * (luma - chroma) + (i === line ? chroma : 0)), 0, lift])
    )
    .join(' ') + ` ${OPAQUE}`;
const scaled = (values: readonly number[], factor: number, lift: number) =>
  [0, 5, 10]
    .map((start) =>
      row(values.slice(start, start + 5).map((value, i) => value * factor + (i === 4 ? lift : 0)))
    )
    .join(' ') + ` ${OPAQUE}`;
const table = (read: (position: number) => number) =>
  channels(
    `type="table" tableValues="${row(Array.from({ length: 65 }, (_, i) => clamp(read(i / 64))))}"`
  );
const sum = (a: string, b: string, k: readonly number[], result: string) =>
  `<feComposite in="${a}" in2="${b}" operator="arithmetic" k1="${k[0]}" k2="${k[1]}" k3="${k[2]}" k4="${k[3]}" result="${result}"/>`;

/** Colour of large glass: the local colour, the wide average and a bend by the squared luma. */
function largeColour(scheme: 'light' | 'dark', side: number, wideBlur: number) {
  const [a, b] =
    scheme === 'light'
      ? [MATRICES.lightLargeA, MATRICES.lightLargeB]
      : [MATRICES.darkLargeA, MATRICES.darkLargeB];
  const share = between(side, a.side, b.side);
  const sized = (from: readonly number[], to: readonly number[]) =>
    from.map((value, i) => mix(value, to[i]!, share));
  const bend = mix(a.bend, b.bend, share);
  return `<feGaussianBlur in="SourceGraphic" stdDeviation="${wideBlur}"/>${SOLID}
<feColorMatrix in="moved" values="${scaled(sized(a.local, b.local), HEADROOM, 0)}" result="local"/>
<feColorMatrix in="wide" values="${scaled(sized(a.wide, b.wide), HEADROOM, LIFT)}" result="far"/>
<feColorMatrix in="moved" values="${matrix(1, 0, 0)}"/><feComponentTransfer result="bend">${table(
    (luma) => LIFT + HEADROOM * bend * luma * luma
  )}</feComponentTransfer>
${sum('local', 'far', [0, 1, 1, -LIFT], 'both')}${sum('both', 'bend', [0, 1, 1, -LIFT], 'packed')}`;
}

/**
 * Colour of small glass. It depends on the mean luma under the shape, which a blur as wide as the
 * shape gives at its centre. `centre` moves that one value to every pixel.
 */
function smallColour(input: LiveGlassInput, centre: string, reach: number) {
  const light = input.scheme === 'light';
  const tones = light ? K.smallToneLight : K.smallToneDark;
  const luma = light ? K.smallLumaLight : K.smallLumaDark;
  const chroma = light ? K.smallChromaLight : K.smallChromaDark;
  const slope = light ? K.smallChromaSlopeLight : K.smallChromaSlopeDark;
  const tone = (average: number) => {
    const place = clamp(average) * (tones.length - 1);
    const index = Math.min(Math.floor(place), tones.length - 2);
    return mix(tones[index]!, tones[index + 1]!, place - index);
  };
  const gain = 2 * HEADROOM * slope;
  // A negative gain works on the inverse, so that the sum keeps full alpha.
  const invert =
    gain < 0
      ? `<feComponentTransfer in="product" result="product">${channels('type="linear" slope="-1" intercept="1"')}</feComponentTransfer>`
      : '';
  const margin = 2 * K.smallMargin * Math.min(input.width, input.height);
  const spread = [input.width, input.height]
    .map((length) => ((length + margin) / Math.sqrt(12)).toFixed(2))
    .join(' ');
  return `<feGaussianBlur in="SourceGraphic" stdDeviation="${spread}"/>${SOLID}${centre}
<feDisplacementMap in="wide" in2="centre" scale="${reach}" xChannelSelector="R" yChannelSelector="G"/>
<feColorMatrix values="${matrix(1, 0, 0)}" result="average"/>
<feComponentTransfer in="average" result="tone">${table(
    (average) => HEADROOM * (tone(average) - luma * average - slope * average)
  )}</feComponentTransfer>
<feColorMatrix in="moved" values="${matrix(HEADROOM * luma, HEADROOM * chroma, LIFT)}" result="local"/>
<feColorMatrix in="moved" values="${matrix(0, 0.5, 0.5)}" result="colour"/>
${sum('average', 'colour', [1, 0, 0, 0], 'product')}${invert}${sum('tone', 'local', [0, 1, 1, -LIFT], 'both')}${sum('both', 'product', [0, 1, Math.abs(gain), Math.min(0, gain)], 'packed')}`;
}

/** The largest strength of a rim, so that its picture stays below 1. */
const RIM_TOP = 1.2;

/**
 * Colour with the rim: `glass + strength * (lift + gain * channel + peak * brightest + tone * luma)`.
 * The added part can be negative. The sum runs at a smaller scale, in the ring of the rim only.
 */
function rimColour(light: boolean) {
  const [lift, gain, peak, tone] = light
    ? [1, K.rimLightPeak + K.rimLightLuma - 1, -K.rimLightPeak, -K.rimLightLuma]
    : [K.rimDarkLift, K.rimDarkGain, K.rimDarkPeak, K.rimDarkLuma];
  const inner = 0.6;
  const outer = 0.4;
  const back = (outer * RIM_TOP * LIFT) / inner;
  const only = (index: number) =>
    `<feColorMatrix in="glass" values="${row([0, 1, 2].flatMap(() => [0, 1, 2, 3, 4].map((i) => (i === index ? 1 : 0))))} ${OPAQUE}" result="only${index}"/>`;
  const inverse = channels('type="linear" slope="-1" intercept="1"');
  return `${only(0)}${only(1)}${only(2)}<feBlend in="only0" in2="only1" mode="lighten"/><feBlend in2="only2" mode="lighten"/><feComponentTransfer result="dull">${inverse}</feComponentTransfer>
<feColorMatrix in="glass" values="${matrix(inner * (gain + tone), inner * gain, inner * (lift + peak) + LIFT)}" result="added"/>
${sum('added', 'dull', [0, 1, -inner * peak, 0], 'added')}${sum('added', 'rim', [1, 0, 0, 0], 'added')}
<feColorMatrix in="rim" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 0 1" result="unrim"/><feComponentTransfer in="glass" result="low">${channels(`type="linear" slope="${outer}"`)}</feComponentTransfer>
${sum('low', 'added', [0, 1, (outer * RIM_TOP) / inner, 0], 'low')}${sum('low', 'unrim', [0, 1, back, -back], 'low')}
<feComponentTransfer in="low">${channels(`type="linear" slope="${1 / outer}"`)}</feComponentTransfer><feComposite in2="rim" operator="in" result="ring"/><feMerge result="rimmed"><feMergeNode in="glass"/><feMergeNode in="ring"/></feMerge>`;
}

/** The glass at rest as one SVG filter. Its layer has the backdrop as input and lies under the content. */
export function createLiveGlassFilter(document: Document, input: LiveGlassInput): LiveGlassFilter {
  const { width, height, scale, scheme } = input;
  const side = Math.min(width, height);
  const radius = Math.min(input.radius, side / 2);
  const outset = Math.ceil(3 * K.shadowBlur + K.shadowDown);
  const w = width + 2 * outset;
  const h = height + 2 * outset;
  const zone = Math.min(K.lensZoneMax, K.lensZoneRegular * side);
  const reach = Math.min(K.lensReachMax, K.lensReachRegular * side);
  const blur = mix(
    K.blurRegularSmall,
    K.blurRegularLarge,
    between(side, K.blurSideSmall, K.blurSideLarge)
  );
  const small = side < K.turnSide;
  const at = (x: number, y: number) => edge(x, y, width / 2, height / 2, radius);
  /** Share of the pixel that the shape covers. */
  const covered = (depth: number) => clamp(depth * scale + 0.5);
  const draw = (paint: Paint) => picture(document, w, h, scale, paint);
  const image = (href: string, result: string) =>
    `<feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="${result}"/>`;

  // `feDisplacementMap` reads at `place + 2 * reach * (channel - 0.5)`.
  const lens = draw((x, y) => {
    const { depth, x: inX, y: inY } = at(x, y);
    const near = clamp(1 - Math.max(0, depth) / zone);
    const share = depth > -1 ? 1 - Math.sqrt(1 - near * near) : 0;
    const pull = small ? 0 : K.lensPull;
    const toX = inX - (pull * x) / (width / 2);
    const toY = inY - (pull * y) / (height / 2);
    const length = Math.hypot(toX, toY) || 1;
    return [
      level(0.5 + (share * toX) / length / 2),
      level(0.5 + (share * toY) / length / 2),
      0,
      255,
    ];
  });
  const shape = draw((x, y) => [255, 255, 255, Math.round(255 * covered(at(x, y).depth))]);
  const strength = mix(K.rimSmall, K.rimLarge, between(side, K.rimSideSmall, K.rimSideLarge));
  const rim = draw((x, y) => {
    const { depth, x: inX, y: inY } = at(x, y);
    const inside = Math.max(0, depth);
    if (depth < -1 || inside >= K.rimWidth) return [0, 0, 0, 0];
    const facing = Math.abs(inX + inY) * Math.SQRT1_2;
    const value = level(
      (strength / RIM_TOP) * (K.rimAcross + K.rimAlong * facing) * (1 - K.rimSlope * inside)
    );
    return [value, value, value, 255];
  });
  const cover = document.createElement('canvas');
  cover.width = shape.width;
  cover.height = shape.height;
  const context = cover.getContext('2d')!;
  context.filter = `blur(${K.shadowBlur * scale}px)`;
  context.drawImage(shape, 0, K.shadowDown * scale);

  const light = scheme === 'light';
  const centreReach = 2 * Math.max(w, h);
  const centre = small
    ? image(
        draw((x, y) => [
          level(0.5 - x / centreReach),
          level(0.5 - y / centreReach),
          0,
          255,
        ]).toDataURL(),
        'centre'
      )
    : '';
  const colour = small
    ? smallColour(input, centre, centreReach)
    : largeColour(scheme, side, K.wideBlur * side);
  const [coverShare, wideShare] = small
    ? [K.shadowCoverSmall, K.shadowWideSmall]
    : light
      ? [K.shadowCoverLight, K.shadowWideLight]
      : [K.shadowCoverDark, K.shadowWideDark];
  const plate = `rgb(${input.fallback.map(level).join()})`;
  const body = `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur.toFixed(3)}" result="soft"/>
${image(lens.toDataURL(), 'lens')}<feDisplacementMap in="soft" in2="lens" scale="${(2 * reach).toFixed(3)}" xChannelSelector="R" yChannelSelector="G" result="moved"/>
${colour}<feComponentTransfer in="packed" result="glass">${channels(`type="linear" slope="${1 / HEADROOM}"`)}</feComponentTransfer>
${image(rim.toDataURL(), 'rim')}${rimColour(light)}<feComposite in="rimmed" in2="SourceGraphic" operator="in" result="lit"/>
${image(shape.toDataURL(), 'shape')}<feFlood flood-color="${plate}" result="plate"/><feMerge><feMergeNode in="plate"/><feMergeNode in="lit"/></feMerge><feComposite in2="shape" operator="in" result="inside"/>
${image(cover.toDataURL(), 'cover')}<feColorMatrix in="cover" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${coverShare} 0" result="dim"/><feMerge result="shaded"><feMergeNode in="SourceGraphic"/><feMergeNode in="dim"/></feMerge>
<feComposite in="wide" in2="cover" operator="in" result="glow"/>${sum('shaded', 'glow', [0, 1, wideShare, 0], 'around')}
<feMerge><feMergeNode in="around"/><feMergeNode in="inside"/></feMerge>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${body}</filter></svg>`;
  return { filter: `url("data:image/svg+xml,${encodeURIComponent(svg)}#f")`, outset };
}
