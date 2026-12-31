import { LIQUID_GLASS_OPTICS as K } from './liquid-glass-optics.generated';
import { LIQUID_GLASS_SHADER } from './liquid-glass-shader.generated';
import type { CanvasBackdropFrame } from './source';
import { arrowCurve, type SurfaceArrow } from '@proto.ui/module-positioning/web';
import { glassBody } from './glass-outline';

/** One shape over one revision of the source. Lengths are CSS pixels. */
type GlassVariant = 'regular' | 'clear' | 'frosted' | 'lens';
export type GlassFrame = Readonly<{
  source: Pick<CanvasBackdropFrame, 'width' | 'height' | 'pixels'> & {
    canvas?: HTMLCanvasElement;
    composed?: boolean;
  };
  /** Left, top, width and height of the shape, as shares of the source. */
  bounds: readonly [number, number, number, number];
  width: number;
  height: number;
  radius: number;
  /** The corners have the flatter outline of the system, as an element with `corner-shape` has. */
  continuous?: boolean;
  /** Part of the same outline. The size above then holds the body and the arrow. */
  arrow?: SurfaceArrow;
  dpr: number;
  /** Pixels of the source per CSS pixel, when it has another resolution than the picture. */
  ratio?: number;
  variant: GlassVariant;
  /** How much larger the shape is shown than its element is laid out. A shadow grows with it. */
  zoom?: number;
  /** The lens reads this many times as far from its middle, so that what it shows looks smaller. */
  view?: readonly [number, number];
  /** A thin lens bends less, adds no haze and has the rim of clear glass. */
  thin?: boolean;
  /** How far a thin lens has come out of its fill, from 0 to 1. It bends and tones by this share. */
  out?: number;
  /** A fill over the glass, channels and opacity from 0 to 1. */
  fill?: readonly [number, number, number, number];
  /** The appearance that is painted. Small glass keeps it and does not turn. */
  scheme: 'light' | 'dark';
  /** Tinted glass is an opaque fill of this colour, channels from 0 to 1. A dark backdrop shades it in the light look. */
  tint?: readonly [number, number, number];
  /** An outline that is no box. The size above is then that of the drawing, from its left upper corner. */
  melt?: Readonly<{
    values: Float32Array;
    columns: number;
    rows: number;
    step: number;
    /** Middle and size of the panel in the drawing, and its shorter side at rest. */
    body: readonly [number, number, number, number];
    rest: number;
    /** The shadow that the panel has at rest. */
    shadow: GlassPaint['shadow'];
  }>;
}>;
/** How far around a part its glass reads the backdrop, in px. The lens bends towards the middle. */
export function glassReach(
  width: number,
  height: number,
  variant: GlassVariant,
  view: readonly [number, number] = [1, 1]
): number {
  if (variant === 'lens') {
    // Only the half-offset rays need a blur margin. The outer rays read sharp, also those of a thin
    // lens. Its rays lie further apart, but the outermost still end within the margin of the blur.
    const reach = (extent: number, scale: number) => {
      const half = (Math.abs(scale) * extent * K.lensZoom) / 2;
      const split = half * K.lensSplit;
      return half - extent / 2 + split + Math.max(split, 3 * K.blurLens);
    };
    return Math.ceil(Math.max(0, reach(width, view[0]), reach(height, view[1]))) + 1;
  }
  const side = Math.min(width, height);
  if (variant === 'frosted') return Math.ceil(3 * Math.max(K.blurFrosted, K.wideBlur * side));
  const small = side < K.turnSide;
  const rim = small ? K.rimOutsideSmall * side : K.rimOutsideLarge;
  const blur = variant === 'clear' ? K.blurClear : K.blurRegularLarge;
  return Math.ceil(3 * (variant === 'clear' || small ? blur : K.wideBlur * side) + rim);
}
export type GlassPaint = Readonly<{
  /** The picture as a data URL, or nothing if a canvas has taken it. */
  image: string | null;
  shadow: Readonly<{
    shape: string;
    color: readonly [number, number, number];
    alpha: number;
  }> | null;
  /** How black the line of 1 px around the shape is. Only frosted glass has one. */
  line: number;
  /** The mean colour of the picture. Reading it can wait for the graphics card. */
  readonly color: string;
}>;

const VERTEX = `#version 300 es
void main() {
  vec2 point = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(point * 2.0 - 1.0, 0.0, 1.0);
}`;

/** One direction of a Gaussian blur. Row 0 of every texture is the top row of the source. */
const BLUR = `#version 300 es
precision highp float;
uniform sampler2D image;
uniform vec2 size;
uniform vec2 stride;
uniform float level;
uniform float sigma;
out vec4 color;
void main() {
  vec2 place = gl_FragCoord.xy / size;
  vec3 total = textureLod(image, place, level).rgb;
  float weight = 1.0;
  // One linear sample between two neighbours, at the balance of their shares, reads both.
  int reach = int(ceil(3.0 * sigma));
  for (int i = 1; i <= reach; i += 2) {
    float near = exp(-float(i * i) / (2.0 * sigma * sigma));
    float far = i < reach ? exp(-float((i + 1) * (i + 1)) / (2.0 * sigma * sigma)) : 0.0;
    float share = near + far;
    vec2 step = (float(i) + far / share) * stride;
    total += share * (textureLod(image, place + step, level).rgb + textureLod(image, place - step, level).rgb);
    weight += 2.0 * share;
  }
  color = vec4(total / weight, 1.0);
}`;

/** The formulas of internal/models/liquid-glass/optics.mjs, with circular corners. */
/**
 * One program for each kind of glass, so that a pixel never runs the code of another kind. A renderer
 * without a graphics card would work through both sides of every branch.
 */
type GlassKind = 'plain' | 'clear' | 'frosted' | 'lens' | 'tinted';
type GlassOutline = 'box' | 'melted' | 'arrowed';
const glassShader = (kind: GlassKind, outline: GlassOutline) => `#version 300 es
precision highp float;
const bool clear = ${kind === 'clear'};
const bool frosted = ${kind === 'frosted'};
const bool lens = ${kind === 'lens'};
const bool tinted = ${kind === 'tinted'};
const bool melted = ${outline === 'melted'};
const bool arrowed = ${outline === 'arrowed'};
${LIQUID_GLASS_SHADER}
uniform sampler2D sharp;
uniform sampler2D blurred;
uniform sampler2D wideAverage;
uniform vec2 pixels;
uniform vec2 size;
uniform vec2 origin;
uniform vec2 scene;
uniform float radius;
uniform float dpr;
uniform float average;
uniform bool dark;
uniform bool thin;
uniform float bent;
uniform vec4 fill;
uniform bool continuous;
uniform sampler2D melt;
uniform vec2 cells;
uniform float cell;
uniform vec4 body;
uniform vec4 arrow;
uniform vec4 arrowSide;
uniform float arrowTip;
uniform float rest;
uniform vec4 shadowColour;
uniform vec3 throwing;
uniform vec2 view;
uniform vec3 tint;
out vec4 color;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float between(float value, float low, float high) {
  return clamp((value - low) / (high - low), 0.0, 1.0);
}

/** The size of the box, without an arrow on it. */
vec2 boxed() {
  return arrowed ? body.zw : size;
}

/** The depth below the edge, and the unit direction inward from there. */
float edge(vec2 place, out vec2 inward) {
  vec2 corner = abs(place) - (boxed() * 0.5 - radius);
  vec2 toward = vec2(place.x < 0.0 ? 1.0 : -1.0, place.y < 0.0 ? 1.0 : -1.0);
  if (corner.x > 0.0 && corner.y > 0.0) {
    inward = toward * normalize(corner);
    return radius - length(corner);
  }
  inward = corner.x > corner.y ? vec2(toward.x, 0.0) : vec2(0.0, toward.y);
  return radius - max(corner.x, corner.y);
}

/** The same for an outline that is given as distances on a grid. */
float meltEdge(vec2 point, out vec2 inward) {
  vec2 one = 1.0 / cells;
  vec2 at = (point / cell + 0.5) * one;
  vec2 slope = vec2(texture(melt, at + vec2(one.x, 0.0)).r - texture(melt, at - vec2(one.x, 0.0)).r,
                    texture(melt, at + vec2(0.0, one.y)).r - texture(melt, at - vec2(0.0, one.y)).r);
  float steep = length(slope);
  inward = steep > 1e-4 ? -slope / steep : vec2(0.0);
  // The blur makes the distances shorter where the outline is tight.
  return -texture(melt, at).r / clamp(steep / (2.0 * cell), 0.4, 1.0);
}

/** How far the measured outline lies below circular corners, for the edges along x and y. */
vec2 cornerSink(vec2 place) {
  if (radius <= 0.0) return vec2(0.0);
  vec2 room = clamp((boxed() / (2.0 * radius) - 1.0) / (GLASS_CORNER_SINK_AT + GLASS_CORNER_SINK_WIDTH - 1.0), 0.0, 1.0);
  vec2 end = (boxed() * 0.5 - abs(place)) / radius;
  vec2 delta = (end - GLASS_CORNER_SINK_AT) / GLASS_CORNER_SINK_WIDTH;
  vec2 near = max(1.0 - delta * delta, 0.0);
  return GLASS_CORNER_SINK * radius * room * near * near;
}

// Use the measured outline for coverage and for each displaced ray.
float lensEdge(vec2 place, out vec2 inward) {
  float depth = edge(place, inward);
  return depth - dot(cornerSink(place), abs(inward.yx));
}

/**
 * The same for the box and its arrow. The uniform is the way out of the box, the middle along the edge
 * and the distance of the edge from the middle of the box.
 */
float arrowEdge(vec2 place, out vec2 inward) {
  float depth = continuous ? lensEdge(place, inward) : edge(place, inward);
  vec2 ahead = abs(arrow.yx);
  float along = dot(place, ahead) - arrow.z;
  float beyond = dot(place, arrow.xy) - arrow.w;
  float away = abs(along);
  float lean = arrowSide.x, slope = arrowSide.y, foot = arrowSide.z, bend = arrowSide.w, tip = arrowTip;
  // Beside the arrow, or nearer to another edge than to the one that it stands on.
  if (away >= foot || depth < -beyond - 1.0) return depth;
  vec2 into;
  float toe = 2.0 * bend;
  vec2 fromFoot = vec2(away - foot, beyond - toe);
  vec2 fromTip = vec2(away, beyond - tip);
  if (dot(fromFoot, vec2(-slope, lean)) <= 0.0) {
    float reach = max(length(fromFoot), 1e-6);
    depth = reach - toe;
    into = fromFoot / reach;
  } else if (dot(fromTip, vec2(-slope, lean)) > 0.0) {
    float reach = max(length(fromTip), 1e-6);
    depth = bend - reach;
    into = -fromTip / reach;
  } else {
    depth = bend + tip * slope - dot(vec2(away, beyond), vec2(lean, slope));
    into = -vec2(lean, slope);
  }
  // Both sides are as near in the middle, where the direction must not jump from one to the other.
  into.x *= sign(along) * min(1.0, away / max(depth, 1e-3));
  if (continuous) depth -= dot(cornerSink(place), ahead) * abs(into.y);
  inward = into.x * ahead + into.y * arrow.xy;
  return depth;
}

// The values of a thin lens lie between those of the held segment and of the held tab.
float thinSide(float side) {
  return clamp((side - GLASS_LENS_THIN_SIDE_A) / (GLASS_LENS_THIN_SIDE_B - GLASS_LENS_THIN_SIDE_A), 0.0, 1.0);
}

// The middle ray also supplies the unsplit backdrop for the rim.
vec2 lensFrom(vec2 at, float zone, float side) {
  vec2 inward;
  float near = clamp(1.0 - max(lensEdge(at, inward), 0.0) / zone, 0.0, 1.0);
  float way = (thin ? mix(GLASS_LENS_THIN_REACH_A, GLASS_LENS_THIN_REACH_B, thinSide(side)) : GLASS_LENS_REACH_LENS * side) * (1.0 - sqrt(1.0 - near * near)) * bent;
  return (origin + size * 0.5 + (at * vec2(mix(1.0, GLASS_LENS_ZOOM, bent), 1.0) + inward * way) * view) / scene;
}

/** The sharp backdrop through a thin lens. It parts the light into seven rays. */
vec3 sevenRays(vec2 place, float inside, float zone, float side) {
  float grown = thinSide(side);
  float apart = clamp(2.0 - 2.0 * inside / mix(GLASS_LENS_THIN_SPLIT_FADE_A, GLASS_LENS_THIN_SPLIT_FADE_B, grown), 0.0, 1.0);
  vec2 split = bent * apart * place.yx * vec2(mix(GLASS_LENS_THIN_SPLIT_ACROSS_A, GLASS_LENS_THIN_SPLIT_ACROSS_B, grown),
                                       mix(GLASS_LENS_THIN_SPLIT_ALONG_A, GLASS_LENS_THIN_SPLIT_ALONG_B, grown));
  vec3 total = vec3(GLASS_LENS_THIN_RED_4, GLASS_LENS_THIN_GREEN_4, GLASS_LENS_THIN_RED_4)
    * textureLod(sharp, lensFrom(place, zone, side), 0.0).rgb;
  // Red comes mostly from one end, blue from the other, green from the middle.
  const vec3 SHARES[3] = vec3[3](vec3(GLASS_LENS_THIN_RED_5, GLASS_LENS_THIN_GREEN_3, GLASS_LENS_THIN_RED_3),
                                 vec3(GLASS_LENS_THIN_RED_6, GLASS_LENS_THIN_GREEN_2, GLASS_LENS_THIN_RED_2),
                                 vec3(GLASS_LENS_THIN_RED_7, GLASS_LENS_THIN_GREEN_1, GLASS_LENS_THIN_RED_1));
  for (int i = 0; i < 3; i++) {
    vec2 away = float(i + 1) * split;
    total += SHARES[i] * textureLod(sharp, lensFrom(place + away, zone, side), 0.0).rgb
           + SHARES[i].bgr * textureLod(sharp, lensFrom(place - away, zone, side), 0.0).rgb;
  }
  return total;
}

vec3 lensColour(vec2 place, float depth, vec2 inward, float side) {
  float inside = max(depth, 0.0);
  float grown = thinSide(side);
  float zone = thin ? mix(GLASS_LENS_THIN_ZONE_A, GLASS_LENS_THIN_ZONE_B, grown) : GLASS_LENS_ZONE_LENS * side;
  float band = clamp(1.0 - inside / zone, 0.0, 1.0);
  vec2 split = GLASS_LENS_SPLIT * pow(band, GLASS_LENS_SPLIT_FALL) * place.yx * size / size.yx;
  vec2 center = lensFrom(place, zone, side);
  vec3 behind = texture(blurred, center).rgb;
  vec3 dispersed = vec3(texture(blurred, lensFrom(place + split, zone, side)).r, behind.g,
                        texture(blurred, lensFrom(place - split, zone, side)).b);
  // Keep the sharp image at native scale. The blurred samples lie halfway
  // between the shared central ray and the outer sharp rays.
  vec2 nativeUV = center - vec2((GLASS_LENS_ZOOM - 1.0) * place.x * view.x / scene.x, 0.0);
  vec3 detail = textureLod(sharp, nativeUV, 0.0).rgb;
  vec3 outer = vec3(textureLod(sharp, lensFrom(place + 2.0 * split, zone, side), 0.0).r, detail.g,
                    textureLod(sharp, lensFrom(place - 2.0 * split, zone, side), 0.0).b);
  vec3 fringe = mix(dispersed, (detail + outer) * 0.5, 0.5 * band);
  float softness = clamp(GLASS_LENS_SOFT * (1.0 - inside / (GLASS_LENS_SOFT_ZONE * side)), 0.0, 1.0);
  vec3 local = thin ? sevenRays(place, inside, zone, side) : mix(detail, fringe, softness);
  // The box under the inner shade is blurred by a formula: a soft step over the depth, moved where it is round.
  float sigma = GLASS_LENS_INNER_BLUR * side;
  vec2 corner = max(abs(place - vec2(0.0, GLASS_LENS_INNER_DOWN * side)) - (size * 0.5 - radius), 0.0);
  float away = length(corner);
  float under = radius - away - (corner.x > 0.0 ? sigma * sigma / (2.0 * max(away, sigma)) : 0.0);
  float dim = 1.0 - (thin ? mix(GLASS_LENS_THIN_INNER_A, GLASS_LENS_THIN_INNER_B, grown) : GLASS_LENS_INNER) * (1.0 - 1.0 / (1.0 + exp(-1.7 * under / sigma)));
  float near = dot(local, LUMA);
  vec3 toned = thin ? GLASS_LENS_THIN_LIFT + GLASS_LENS_THIN_GAIN * local
                    : GLASS_LENS_LIFT + GLASS_LENS_LUMA * near + GLASS_LENS_CHROMA * (local - near);
  vec3 glass = dim * clamp(toned, 0.0, 1.0);

  if (thin) {
    glass = mix(local, glass, bent);
    glass = clamp(mix(glass, glassRimClear(glass), bent * glassRim(inside, inward, GLASS_RIM_ANGLE)), 0.0, 1.0);
    return mix(glass, fill.rgb, fill.a);
  }

  float tone = dot(behind, LUMA);
  float facing = -dot(inward, vec2(cos(radians(GLASS_RIM_ANGLE)), sin(radians(GLASS_RIM_ANGLE))));
  float dark = clamp(-facing, 0.0, 1.0) * clamp(1.0 - inside / GLASS_LENS_RIM_DARK_WIDTH, 0.0, 1.0);
  glass = mix(glass, GLASS_LENS_RIM_DARK_LIFT + GLASS_LENS_RIM_DARK_LUMA * tone + GLASS_LENS_RIM_DARK_GAIN * behind,
              clamp(GLASS_LENS_RIM_DARK * dark, 0.0, 1.0));
  float light = clamp(facing + GLASS_LENS_RIM_SHIFT, 0.0, 1.0) * clamp(1.0 - inside / GLASS_LENS_RIM_LIGHT_WIDTH, 0.0, 1.0);
  glass = mix(glass, clamp(GLASS_LENS_RIM_LIGHT_LIFT + GLASS_LENS_RIM_LIGHT_LUMA * tone + GLASS_LENS_RIM_LIGHT_GAIN * behind, 0.0, 1.0),
              clamp(GLASS_LENS_RIM_LIGHT * light, 0.0, 1.0));
  return clamp(glass, 0.0, 1.0);
}

void main() {
  vec2 point = vec2(gl_FragCoord.x, pixels.y - gl_FragCoord.y) / pixels * size;
  vec4 box = melted || arrowed ? body : vec4(size * 0.5, size);
  vec2 place = point - box.xy;
  // A melted body has the look of the panel at rest and the bend of its size now.
  float side = melted ? rest : min(box.z, box.w);
  float bent = min(box.z, box.w);
  vec2 inward;
  float depth = melted ? meltEdge(point, inward) : arrowed ? arrowEdge(place, inward)
                       : lens || continuous ? lensEdge(place, inward) : edge(place, inward);
  float covered = clamp(depth * dpr + 0.5, 0.0, 1.0);
  // Keep all lens fragments on the same sampling path, including the helper
  // lanes that provide derivatives at a partially covered edge.
  if (lens) {
    color = vec4(lensColour(place, depth, inward, side) * covered, covered);
    return;
  }

  vec4 shade = vec4(0.0);
  if (melted) {
    // The shadow of a box is a soft step over the distance to its edge: further down, and wider.
    float away = texture(melt, ((point - vec2(0.0, throwing.x)) / cell + 0.5) / cells).r - throwing.z;
    float share = shadowColour.a / (1.0 + exp(1.7 * away / throwing.y));
    shade = vec4(shadowColour.rgb * share, share) * (1.0 - covered);
  }
  if (covered <= 0.0) {
    color = shade;
    return;
  }

  bool small = !frosted && side < GLASS_TURN_SIDE;
  float zone = min(GLASS_LENS_ZONE_MAX, (clear ? GLASS_LENS_ZONE_CLEAR : GLASS_LENS_ZONE_REGULAR) * bent);
  float reach = min(GLASS_LENS_REACH_MAX, (clear ? GLASS_LENS_REACH_CLEAR : GLASS_LENS_REACH_REGULAR) * bent);
  float near = clamp(1.0 - max(depth, 0.0) / zone, 0.0, 1.0);
  vec2 direction = inward;
  if (!clear && side >= GLASS_TURN_SIDE) {
    direction -= GLASS_LENS_PULL * place / (box.zw * 0.5);
    direction /= max(length(direction), 1e-6);
  }
  vec2 from = origin + point;
  if (!frosted) from += direction * reach * (1.0 - sqrt(1.0 - near * near));
  vec3 local = texture(blurred, from / scene).rgb;
  float luma = dot(local, LUMA);

  vec3 glass;
  if (tinted) {
    glass = tint;
  } else if (clear) {
    glass = GLASS_CLEAR_LIFT + GLASS_CLEAR_GAIN * local;
  } else if (small) {
    float tone = dark
      ? glassSmallToneDark(average) + GLASS_SMALL_LUMA_DARK_BLACK * (1.0 - average) * (luma - average)
      : glassSmallToneLight(average) + GLASS_SMALL_LUMA_LIGHT * (luma - average);
    float chroma = dark
      ? GLASS_SMALL_CHROMA_DARK + GLASS_SMALL_CHROMA_SLOPE_DARK * average
      : GLASS_SMALL_CHROMA_LIGHT + GLASS_SMALL_CHROMA_SLOPE_LIGHT * average;
    glass = tone + chroma * (local - luma);
  } else {
    float share = between(side, GLASS_LARGE_SIDE_A, GLASS_LARGE_SIDE_B);
    vec3 wide = texture(wideAverage, (origin + point) / scene).rgb;
    float far = dot(wide, LUMA);
    vec4 gains = dark
      ? mix(vec4(GLASS_LARGE_LIFT_DARK_A, GLASS_LARGE_LUMA_DARK_A, GLASS_LARGE_BEND_DARK_A, GLASS_LARGE_WIDE_LUMA_DARK_A),
            vec4(GLASS_LARGE_LIFT_DARK_B, GLASS_LARGE_LUMA_DARK_B, GLASS_LARGE_BEND_DARK_B, GLASS_LARGE_WIDE_LUMA_DARK_B), share)
      : mix(vec4(GLASS_LARGE_LIFT_LIGHT_A, GLASS_LARGE_LUMA_LIGHT_A, GLASS_LARGE_BEND_LIGHT_A, GLASS_LARGE_WIDE_LUMA_LIGHT_A),
            vec4(GLASS_LARGE_LIFT_LIGHT_B, GLASS_LARGE_LUMA_LIGHT_B, GLASS_LARGE_BEND_LIGHT_B, GLASS_LARGE_WIDE_LUMA_LIGHT_B), share);
    vec2 chroma = dark
      ? mix(vec2(GLASS_LARGE_CHROMA_DARK_A, GLASS_LARGE_WIDE_CHROMA_DARK_A),
            vec2(GLASS_LARGE_CHROMA_DARK_B, GLASS_LARGE_WIDE_CHROMA_DARK_B), share)
      : mix(vec2(GLASS_LARGE_CHROMA_LIGHT_A, GLASS_LARGE_WIDE_CHROMA_LIGHT_A),
            vec2(GLASS_LARGE_CHROMA_LIGHT_B, GLASS_LARGE_WIDE_CHROMA_LIGHT_B), share);
    glass = dot(gains, vec4(1.0, luma, luma * luma, far))
      + chroma.x * (local - luma) + chroma.y * (wide - far);
  }
  glass = clamp(glass, 0.0, 1.0);

  if (frosted) {
    if (depth < GLASS_RIM_WIDTH) {
      float level = dot(glass, LUMA);
      glass = dark
        ? GLASS_FROSTED_RIM_DARK_LIFT + GLASS_FROSTED_RIM_DARK_LUMA * level + GLASS_FROSTED_RIM_DARK_CHROMA * (glass - level)
        : GLASS_FROSTED_RIM_LIGHT_LIFT + GLASS_FROSTED_RIM_LIGHT_LUMA * level + GLASS_FROSTED_RIM_LIGHT_CHROMA * (glass - level);
    }
    color = vec4(clamp(glass, 0.0, 1.0) * covered, covered);
    return;
  }
  // Both sides of an arrow have as much light as the edge that it stands on.
  vec2 lit = arrowed && abs(dot(place, abs(arrow.yx)) - arrow.z) < arrowSide.z && dot(place, arrow.xy) > arrow.w - GLASS_RIM_WIDTH - arrowSide.w
    ? -arrow.xy : inward;
  float strength = glassRim(max(depth, 0.0), lit, GLASS_RIM_ANGLE);
  if (strength > 0.0) {
    vec3 light;
    if (tinted) {
      light = dark ? glassRimTintDark(tint) : glassRimClear(tint);
    } else if (clear) {
      light = glassRimClear(local);
    } else {
      float away = small ? GLASS_RIM_OUTSIDE_SMALL * side : GLASS_RIM_OUTSIDE_LARGE;
      vec3 outside = texture(blurred, (origin + point - inward * away) / scene).rgb;
      light = dark ? glassRimDark(glass, outside) : glassRimLight(glass, outside);
    }
    glass = clamp(mix(glass, light, strength), 0.0, 1.0);
  }
  color = vec4(glass * covered, covered) + shade;
}`;

const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const between = (value: number, low: number, high: number) =>
  Math.min(1, Math.max(0, (value - low) / (high - low)));

/** Mean luma of the source under the shape, widened on all sides by `small-margin`. */
function meanLuma({ source, bounds, width, height, radius }: GlassFrame): number {
  const margin = K.smallMargin * Math.min(width, height);
  const scaleX = (bounds[2] * source.width) / width;
  const scaleY = (bounds[3] * source.height) / height;
  const left = bounds[0] * source.width;
  const top = bounds[1] * source.height;
  const stepX = Math.max(1, Math.floor(((width + 2 * margin) * scaleX) / 96));
  const stepY = Math.max(1, Math.floor(((height + 2 * margin) * scaleY) / 96));
  let total = 0;
  let count = 0;
  const lastRow = Math.min(source.height, top + (height + margin) * scaleY);
  const lastColumn = Math.min(source.width, left + (width + margin) * scaleX);
  for (let row = Math.max(0, Math.floor(top - margin * scaleY)); row < lastRow; row += stepY)
    for (
      let column = Math.max(0, Math.floor(left - margin * scaleX));
      column < lastColumn;
      column += stepX
    ) {
      const x = Math.abs((column + 0.5 - left) / scaleX - width / 2) - (width / 2 - radius);
      const y = Math.abs((row + 0.5 - top) / scaleY - height / 2) - (height / 2 - radius);
      const outside = x > 0 && y > 0 ? Math.hypot(x, y) : Math.max(x, y);
      if (outside - radius > margin) continue;
      const at = 4 * (row * source.width + column);
      total +=
        0.2126 * source.pixels[at]! +
        0.7152 * source.pixels[at + 1]! +
        0.0722 * source.pixels[at + 2]!;
      count++;
    }
  return count ? total / count / 255 : 0;
}

/** The blurred colour of the source in the middle of the shape, from 0 to 255. */
function centreColour({ source, bounds, width, height }: GlassFrame, sigma: number): number[] {
  const scaleX = (bounds[2] * source.width) / width;
  const scaleY = (bounds[3] * source.height) / height;
  const middleX = (bounds[0] + bounds[2] / 2) * source.width - 0.5;
  const middleY = (bounds[1] + bounds[3] / 2) * source.height - 0.5;
  const total = [0, 0, 0];
  let weight = 0;
  // Steps of an eighth of sigma. The edge of the source goes on beyond it, as in the blur.
  for (let down = -24; down <= 24; down++) {
    const row = Math.min(
      source.height - 1,
      Math.max(0, Math.round(middleY + (down / 8) * sigma * scaleY))
    );
    for (let across = -24; across <= 24; across++) {
      const column = Math.min(
        source.width - 1,
        Math.max(0, Math.round(middleX + (across / 8) * sigma * scaleX))
      );
      const share = Math.exp(-(down * down + across * across) / 128);
      const at = 4 * (row * source.width + column);
      for (let i = 0; i < 3; i++) total[i]! += share * source.pixels[at + i]!;
      weight += share;
    }
  }
  return total.map((value) => value / weight);
}

/** How much black small glass lays over the backdrop under full shadow. */
function smallShadow(scheme: 'light' | 'dark', average: number): number {
  if (scheme === 'dark') return K.shadowSmallDark;
  const [from, to] = [K.shadowSmallLightFrom, K.shadowSmallLightTo];
  if (average > to) return K.shadowSmallLightWhite;
  return mix(K.shadowSmallLight, K.shadowSmallLightHigh, between(average, from, to));
}

/** The shadow of regular glass, by the mean luma under small glass or the wide colour under large. */
export function regularShadow(
  scheme: 'light' | 'dark',
  below: number | readonly number[]
): NonNullable<GlassPaint['shadow']> {
  // The blur of a box shadow is twice a sigma, and its spread grows the radius as well.
  const shape = `0 ${K.shadowDown}px ${2 * K.shadowBlur}px ${K.shadowGrow}px`;
  if (typeof below === 'number')
    return { shape, color: [0, 0, 0], alpha: smallShadow(scheme, below) };
  const [cover, share] =
    scheme === 'light'
      ? [K.shadowCoverLight, K.shadowWideLight]
      : [K.shadowCoverDark, K.shadowWideDark];
  // `backdrop * (1 - cover) + share * wide` is a colour laid over the backdrop. The colour is the
  // wide average at the centre of the shape.
  const [red, green, blue] = below.map((value) => (value * share) / cover);
  return { shape, color: [red!, green!, blue!], alpha: cover };
}

/** The shadow of frosted glass and the black of the line of 1 px around it. */
export function frostedShadow(scheme: 'light' | 'dark') {
  const dark = scheme === 'dark';
  const shadow: NonNullable<GlassPaint['shadow']> = {
    shape: `0 ${K.frostedShadowDown}px ${2 * K.frostedShadowBlur}px`,
    color: [0, 0, 0],
    alpha: dark ? K.frostedShadowDark : K.frostedShadowLight,
  };
  return { shadow, line: dark ? K.frostedLineDark : K.frostedLineLight };
}

/**
 * The fill of light tinted regular glass at rest. A dark fill is the tint itself. Small glass fades to
 * the tint over dark backdrops, because it has the dark look there at Apple.
 */
function shadeTint(
  tint: readonly [number, number, number],
  small: boolean,
  average: number
): readonly [number, number, number] {
  const [red, green, blue] = tint;
  const most = Math.max(...tint);
  const saturation = most ? 1 - Math.min(...tint) / most : 0;
  const shade = K.tintShadeLight * Math.min(1, K.tintShadeChroma * saturation);
  const fade = small ? between(average, K.tintShadeSmallFrom, K.tintShadeSmallTo) : 1;
  const rest = 1 - shade * fade * (1 - average);
  return [rest * red, rest * green, rest * blue];
}

type Picture = { texture: WebGLTexture; width: number; height: number };

type Layer = { frame?: GlassFrame['source']; picture?: Picture; mipmapped?: boolean };
type Region = { left: number; top: number; right: number; bottom: number };
type Blur = {
  layer: Layer | null;
  key: string;
  picture: Picture;
  sigma: number;
  regions: Region[];
};

/** A new crop can have exactly the same pixels, even when its origin or the scene changes. */
function sameCrop(a: GlassFrame['source'], b: GlassFrame['source']) {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let i = 0; i < a.pixels.length; i++) if (a.pixels[i] !== b.pixels[i]) return false;
  return true;
}

/** The same glass with the size and the place of its body alone. */
function withoutArrow(frame: GlassFrame, body: ReturnType<typeof glassBody>): GlassFrame {
  const [x, y, width, height] = frame.bounds;
  const [across, down] = [width / frame.width, height / frame.height];
  return {
    ...frame,
    width: body.width,
    height: body.height,
    bounds: [x + body.left * across, y + body.top * down, body.width * across, body.height * down],
  };
}

/** Keep the original texture coordinates and restrict only the fragments the blur writes. */
function region(frame: GlassFrame, { width, height }: Picture): Region {
  const { variant, bounds, view } = frame;
  const body = glassBody(frame);
  const side = Math.min(body.width, body.height);
  const bends = variant !== 'frosted';
  // Refraction points inward on each axis. Only travel beyond half the side can
  // cross the opposite edge. The rim also reads a little way outside the box.
  const reach = Math.min(
    K.lensReachMax,
    side * (variant === 'clear' ? K.lensReachClear : K.lensReachRegular)
  );
  const rim = side < K.turnSide ? K.rimOutsideSmall * side : K.rimOutsideLarge;
  const pad = bends ? Math.max(rim, reach - side / 2) : 0;
  const extra = (extent: number, scale = 1) => {
    if (variant !== 'lens') return pad / extent;
    // Only blurred rays read this region, at most split * extent / 2 off-axis.
    // The bend points toward the centre of the displaced channel, so its
    // furthest possible overshoot and the zoomed offset bound opposite ends.
    const offset = ((1 + K.lensSplit) * K.lensZoom) / 2;
    const bend = (K.lensReachLens * side) / extent;
    return Math.max(0, Math.max(offset, bend) * Math.abs(scale) - 0.5);
  };
  const x = extra(frame.width, view?.[0]) * bounds[2];
  const y = extra(frame.height, view?.[1]) * bounds[3];
  // Include bilinear neighbours and allow for shader coordinate rounding.
  return {
    left: Math.max(0, Math.floor((bounds[0] - x) * width) - 2),
    top: Math.max(0, Math.floor((bounds[1] - y) * height) - 2),
    right: Math.min(width, Math.ceil((bounds[0] + bounds[2] + x) * width) + 2),
    bottom: Math.min(height, Math.ceil((bounds[1] + bounds[3] + y) * height) + 2),
  };
}

function createProgram(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram()!;
  const shaders = [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const;
  for (const [type, text] of shaders) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('glass-shader-failed');
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    at(name: string) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name)!;
    },
  };
}

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) return null;
  const blurring = createProgram(gl, BLUR);
  const programs = new Map<string, ReturnType<typeof createProgram>>();
  const target = gl.createFramebuffer();
  // Eight bits are enough for the picture, but two rounded passes show as steps in soft colours.
  const fine = Boolean(gl.getExtension('EXT_color_buffer_float'));
  // A crop with flat boxes must never evict the underlying scene on each switch.
  const scene: Layer = {},
    crop: Layer = {};
  const blurs: Blur[] = [];
  let scratch: Picture | undefined;
  let melt: WebGLTexture | null = null;
  let samples = new Uint8Array(0);
  const counts = { blurs: 0, paints: 0, extensions: 0 };

  function picture(width: number, height: number, reuse?: Picture, pixels?: Uint8Array): Picture {
    const texture = reuse?.texture ?? gl!.createTexture()!;
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    if (reuse?.width === width && reuse.height === height) {
      if (pixels)
        gl!.texSubImage2D(
          gl!.TEXTURE_2D,
          0,
          0,
          0,
          width,
          height,
          gl!.RGBA,
          gl!.UNSIGNED_BYTE,
          pixels
        );
      return reuse;
    }
    if (pixels || !fine)
      gl!.texImage2D(
        gl!.TEXTURE_2D,
        0,
        gl!.RGBA8,
        width,
        height,
        0,
        gl!.RGBA,
        gl!.UNSIGNED_BYTE,
        pixels ?? null
      );
    else
      gl!.texImage2D(
        gl!.TEXTURE_2D,
        0,
        gl!.RGBA16F,
        width,
        height,
        0,
        gl!.RGBA,
        gl!.HALF_FLOAT,
        null
      );
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    return { texture, width, height };
  }

  function pass(from: Picture, to: Picture, across: boolean, level: number, sigma: number) {
    gl!.useProgram(blurring.program);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, target);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, to.texture, 0);
    gl!.viewport(0, 0, to.width, to.height);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, from.texture);
    gl!.uniform1i(blurring.at('image'), 0);
    gl!.uniform2f(blurring.at('size'), to.width, to.height);
    gl!.uniform2f(blurring.at('stride'), across ? 1 / to.width : 0, across ? 0 : 1 / to.height);
    gl!.uniform1f(blurring.at('level'), level);
    gl!.uniform1f(blurring.at('sigma'), sigma);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  function clear() {
    for (const { picture } of blurs) gl!.deleteTexture(picture.texture);
    blurs.length = 0;
    for (const entry of [scene.picture, crop.picture, scratch])
      if (entry) gl!.deleteTexture(entry.texture);
    gl!.deleteTexture(melt);
  }

  function upload(frame: GlassFrame['source']) {
    const layer = frame.composed ? crop : scene;
    if (layer.frame === frame || (frame.composed && layer.frame && sameCrop(layer.frame, frame)))
      return layer;
    for (const blur of blurs) if (blur.layer === layer) blur.layer = null;
    layer.picture = picture(frame.width, frame.height, layer.picture, frame.pixels);
    if (layer.mipmapped) gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    layer.mipmapped = false;
    layer.frame = frame;
    return layer;
  }

  /** Each sigma keeps up to eight computed rectangles, then finishes the whole texture. */
  function blur(layer: Layer, frame: GlassFrame, sigma: number): Picture {
    const source = layer.picture!;
    // A growing part slides sigma through a continuous range; quantising to
    // 0.25 px keeps the 8-entry LRU from churning on every spring frame.
    // The backdrop blur is invisible at this step, and both blurs share it.
    sigma = Math.round(sigma * 4) / 4;
    const key = sigma.toFixed(2);
    const index = blurs.findIndex((entry) => entry.layer === layer && entry.key === key);
    // Extensions must use the same kernel as the first region of this rounded key.
    if (index >= 0) sigma = blurs[index]!.sigma;
    // Half the resolution cannot be told apart from this radius on, a quarter of it from 16 px on.
    // Clear glass, through which sharp text can be read, keeps all pixels up to 3 pixels per point.
    const level = Math.max(sigma < 4.3 ? 0 : 1, Math.floor(Math.log2(sigma / 4)));
    const width = Math.max(1, source.width >> level);
    const height = Math.max(1, source.height >> level);
    let entry: Blur;
    if (index >= 0) {
      entry = blurs.splice(index, 1)[0]!;
    } else {
      // Keep at most eight outputs across both layers, reusing retired storage first.
      const retired = blurs.findIndex((item) => !item.layer);
      const reuse =
        retired >= 0 ? blurs.splice(retired, 1)[0] : blurs.length >= 8 ? blurs.shift() : undefined;
      entry = { layer, key, sigma, picture: picture(width, height, reuse?.picture), regions: [] };
      counts.blurs++;
    }
    blurs.push(entry);
    const whole = entry.picture;
    let area = region(frame, whole);
    if (
      entry.regions.some(
        (r) =>
          r.left <= area.left &&
          r.top <= area.top &&
          r.right >= area.right &&
          r.bottom >= area.bottom
      )
    )
      return whole;
    if (entry.regions.length) counts.extensions++;
    if (entry.regions.length >= 8) {
      area = { left: 0, top: 0, right: width, bottom: height };
      entry.regions.length = 0;
    }
    // Only a wide kernel needs mip levels. A new upload starts at level zero.
    if (level && !layer.mipmapped) {
      gl!.bindTexture(gl!.TEXTURE_2D, source.texture);
      gl!.generateMipmap(gl!.TEXTURE_2D);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_NEAREST);
      layer.mipmapped = true;
    }
    const step = 2 ** level;
    const already = level ? (step * step - 1) / 12 + (step * step) / 6 : 0;
    const rest = Math.sqrt(sigma * sigma - already) / step;
    scratch = picture(width, height, scratch);
    // The vertical pass needs extra rows of the horizontal pass, including linear filtering.
    const rows = Math.ceil(3 * rest) + 2;
    const { left, top, right, bottom } = area;
    gl!.enable(gl!.SCISSOR_TEST);
    gl!.scissor(left - 1, top - rows, right - left + 2, bottom - top + 2 * rows);
    pass(source, scratch, true, level, rest);
    gl!.scissor(left, top, right - left, bottom - top);
    pass(scratch, whole, false, 0, rest);
    gl!.disable(gl!.SCISSOR_TEST);
    entry.regions.push(area);
    return whole;
  }

  return {
    gl,
    counts,
    clear,
    render(frame: GlassFrame, take?: (picture: HTMLCanvasElement) => void): GlassPaint {
      const { width, height, dpr, ratio = dpr, variant, scheme, bounds } = frame;
      if (gl.isContextLost()) throw new Error('webgl2-context-lost');
      const layer = upload(frame.source);
      const part = glassBody(frame);
      const side = frame.melt?.rest ?? Math.min(part.width, part.height);
      const own = frame.arrow ? withoutArrow(frame, part) : frame;
      const [clearGlass, lens] = [variant === 'clear', variant === 'lens'];
      const frosted = variant === 'frosted';
      const plain = clearGlass || lens;
      // 着色时填充和边缘都只用 tint，保留完整纹理绑定即可。大尺寸阴影仍需宽模糊。
      const tinted = Boolean(frame.tint) && !plain;
      const sigma = clearGlass
        ? K.blurClear
        : lens
          ? K.blurLens
          : frosted
            ? K.blurFrosted
            : mix(
                K.blurRegularSmall,
                K.blurRegularLarge,
                between(side, K.blurSideSmall, K.blurSideLarge)
              );
      const local = tinted ? layer.picture! : blur(layer, frame, ratio * sigma);
      const small = !frosted && side < K.turnSide;
      const wide = plain || small ? local : blur(layer, frame, ratio * K.wideBlur * side);
      const shades = tinted && scheme === 'light';
      const average = shades || (small && !plain && !tinted) ? meanLuma(own) : 0;
      const fill = shades ? shadeTint(frame.tint!, small, average) : frame.tint;
      const sceneWidth = width / bounds[2];
      const sceneHeight = height / bounds[3];

      let shadow: GlassPaint['shadow'] = null;
      if (lens) {
        // Shares of the side, so that the shadow of a growing part grows with it.
        const own = side / (frame.zoom ?? 1);
        const [down, blurred] = [K.lensShadowDown * own, 2 * K.lensShadowBlur * own];
        const grey = 255 * K.lensShadowGrey;
        shadow = {
          shape: `0 ${down.toFixed(2)}px ${blurred.toFixed(2)}px`,
          color: [grey, grey, grey],
          alpha: K.lensShadow,
        };
      } else if (frosted) {
        shadow = frostedShadow(scheme).shadow;
      } else if (!clearGlass && !frame.melt) {
        shadow = regularShadow(scheme, small ? average : centreColour(own, K.wideBlur * side));
      }

      const columns = Math.max(1, Math.round(width * dpr));
      const rows = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== columns) canvas.width = columns;
      if (canvas.height !== rows) canvas.height = rows;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      const kind = lens
        ? 'lens'
        : clearGlass
          ? 'clear'
          : frosted
            ? 'frosted'
            : fill
              ? 'tinted'
              : 'plain';
      // The code for a melted outline is a program of its own, so that glass at rest never runs it.
      const outlined = frame.melt ? 'melted' : frame.arrow ? 'arrowed' : 'box';
      const name = `${kind} ${outlined}`;
      let glassing = programs.get(name);
      if (!glassing)
        programs.set(name, (glassing = createProgram(gl, glassShader(kind, outlined))));
      gl.useProgram(glassing.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, local.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, wide.texture);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, layer.picture!.texture);
      gl.uniform1i(glassing.at('sharp'), 2);
      gl.uniform1i(glassing.at('blurred'), 0);
      gl.uniform1i(glassing.at('wideAverage'), 1);
      gl.uniform2f(glassing.at('pixels'), canvas.width, canvas.height);
      gl.uniform2f(glassing.at('size'), width, height);
      gl.uniform2f(glassing.at('origin'), bounds[0] * sceneWidth, bounds[1] * sceneHeight);
      gl.uniform2f(glassing.at('scene'), sceneWidth, sceneHeight);
      gl.uniform1f(glassing.at('radius'), Math.min(frame.radius, side / 2));
      gl.uniform1f(glassing.at('dpr'), dpr);
      gl.uniform1f(glassing.at('average'), average);
      gl.uniform3f(glassing.at('tint'), ...(fill ?? ([0, 0, 0] as const)));
      gl.uniform1i(glassing.at('dark'), scheme === 'dark' ? 1 : 0);
      gl.uniform1i(glassing.at('thin'), frame.thin ? 1 : 0);
      gl.uniform1f(glassing.at('bent'), frame.out ?? 1);
      gl.uniform4f(glassing.at('fill'), ...(frame.fill ?? ([0, 0, 0, 0] as const)));
      gl.uniform1i(glassing.at('continuous'), frame.continuous ? 1 : 0);
      gl.uniform2f(glassing.at('view'), ...(frame.view ?? ([1, 1] as const)));
      if (frame.arrow && !frame.melt) {
        const { edge, at } = frame.arrow;
        const { round, tip, sin, cos, foot } = arrowCurve(frame.arrow);
        const upright = edge === 'top' || edge === 'bottom';
        const way = edge === 'top' || edge === 'left' ? -1 : 1;
        const [length, across] = upright ? [part.width, part.height] : [part.height, part.width];
        const [x, y] = upright ? [0, way] : [way, 0];
        gl.uniform4f(
          glassing.at('body'),
          part.left + part.width / 2,
          part.top + part.height / 2,
          part.width,
          part.height
        );
        gl.uniform4f(glassing.at('arrow'), x, y, at - length / 2, across / 2);
        gl.uniform4f(glassing.at('arrowSide'), sin, cos, foot, round);
        gl.uniform1f(glassing.at('arrowTip'), tip);
      }
      if (frame.melt) {
        gl.uniform1i(glassing.at('melt'), 3);
        gl.uniform4f(glassing.at('body'), ...frame.melt.body);
        gl.uniform1f(glassing.at('rest'), frame.melt.rest);
        gl.uniform2f(glassing.at('cells'), frame.melt.columns, frame.melt.rows);
        gl.uniform1f(glassing.at('cell'), frame.melt.step);
        const { shadow: thrown } = frame.melt;
        const channels = thrown ? thrown.color.map((channel) => channel / 255) : [0, 0, 0];
        gl.uniform4f(
          glassing.at('shadowColour'),
          ...(channels as [number, number, number]),
          thrown?.alpha ?? 0
        );
        gl.uniform3f(glassing.at('throwing'), K.shadowDown, K.shadowBlur, K.shadowGrow);
        outline(frame.melt);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      counts.paints++;
      // In the same task as the draw, while the drawing buffer still holds it.
      const line = frosted ? frostedShadow(scheme).line : 0;
      if (!take) return { image: canvas.toDataURL('image/png'), shadow, line, color: meanColor() };
      take(canvas);
      return { image: null, shadow, line, color: '' };
    },
  };

  /** Half floats, because every device filters those. */
  function outline({ values, columns, rows }: NonNullable<GlassFrame['melt']>) {
    gl!.activeTexture(gl!.TEXTURE3);
    melt ??= gl!.createTexture()!;
    gl!.bindTexture(gl!.TEXTURE_2D, melt);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R16F, columns, rows, 0, gl!.RED, gl!.FLOAT, values);
    for (const name of [gl!.TEXTURE_WRAP_S, gl!.TEXTURE_WRAP_T])
      gl!.texParameteri(gl!.TEXTURE_2D, name, gl!.CLAMP_TO_EDGE);
    for (const name of [gl!.TEXTURE_MIN_FILTER, gl!.TEXTURE_MAG_FILTER])
      gl!.texParameteri(gl!.TEXTURE_2D, name, gl!.LINEAR);
  }

  /** The mean of nine points well inside the shape that was just drawn. */
  function meanColor() {
    const left = Math.floor(0.3 * canvas.width);
    const top = Math.floor(0.3 * canvas.height);
    const width = Math.floor(0.7 * canvas.width) - left + 1;
    const height = Math.floor(0.7 * canvas.height) - top + 1;
    // One synchronous read of the smallest rectangle containing all nine samples.
    const bytes = 4 * width * height;
    if (samples.length < bytes) samples = new Uint8Array(bytes);
    gl!.readPixels(left, top, width, height, gl!.RGBA, gl!.UNSIGNED_BYTE, samples);
    const sum = [0, 0, 0];
    for (const x of [0, Math.floor(canvas.width / 2) - left, width - 1])
      for (const y of [0, Math.floor(canvas.height / 2) - top, height - 1]) {
        const at = 4 * (y * width + x);
        for (let i = 0; i < 3; i++) sum[i]! += samples[at + i]! / 9;
      }
    return `rgb(${sum.map(Math.round).join(', ')})`;
  }
}

type Pool = {
  canvas: HTMLCanvasElement;
  renderer: ReturnType<typeof createRenderer>;
  listeners: Set<() => void>;
  stop(): void;
};
/** One WebGL context for a document: a browser allows only a few, and all parts share the blurs. */
const pools = new WeakMap<Document, Pool>();

export function acquireGlassProgram(document: Document, invalidated: () => void) {
  let pool = pools.get(document);
  if (!pool) {
    const canvas = document.createElement('canvas');
    const listeners = new Set<() => void>();
    const notify = () => [...listeners].forEach((listener) => listener());
    const made: Pool = {
      canvas,
      renderer: createRenderer(canvas),
      listeners,
      stop() {
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', restored);
      },
    };
    const lost = (event: Event) => {
      event.preventDefault();
      made.renderer = null;
      notify();
    };
    const restored = () => {
      made.renderer = createRenderer(canvas);
      notify();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    pools.set(document, made);
    pool = made;
  }
  const { listeners } = pool;
  const listener = () => invalidated();
  listeners.add(listener);
  return {
    get ready() {
      return pool.renderer !== null;
    },
    render(frame: GlassFrame, take?: (picture: HTMLCanvasElement) => void): GlassPaint {
      if (!pool.renderer) throw new Error('webgl2-unavailable');
      return pool.renderer.render(frame, take);
    },
    release() {
      if (!listeners.delete(listener) || listeners.size) return;
      pool.stop();
      pools.delete(document);
      pool.renderer?.clear();
      pool.renderer?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

/** For tests and measurements: how much was computed so far. */
export function inspectGlassProgram(document: Document) {
  const pool = pools.get(document);
  return {
    parts: pool?.listeners.size ?? 0,
    ...(pool?.renderer?.counts ?? { blurs: 0, paints: 0, extensions: 0 }),
  };
}
