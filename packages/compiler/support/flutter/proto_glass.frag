// Liquid Glass in one pass over the blurred backdrop. The formulas are those of
// internal/models/liquid-glass/optics.mjs and the measured touch light (TOUCH in @proto.ui/core).
#include <flutter/runtime_effect.glsl>
#include "proto_optics.glsl"

uniform vec2 u_texture; // set by the engine
uniform vec2 u_corner; // top left of the part in the texture
uniform vec2 u_across; // one logical pixel to the right, in the texture
uniform vec2 u_down; // one logical pixel down, in the texture
uniform vec2 u_size; // of the part, in logical pixels
uniform float u_radius;
uniform float u_clear; // 1 for clear glass, 0 for regular
uniform float u_dark; // 1 for the dark scheme, 0 for the light one
uniform float u_tinted; // 1 for style-fill tinted regular glass
uniform vec3 u_tint; // resolved style fill, sRGB 0 to 1
uniform float u_pressed; // 1 while the press candidate holds
uniform vec2 u_spot; // finger contact in local pixels
uniform float u_frosted; // 1 for frosted glass, with u_clear 0
uniform sampler2D u_backdrop;

out vec4 color;

float unit(float value) { return clamp(value, 0.0, 1.0); }
float between(float value, float from, float to) { return unit((value - from) / (to - from)); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 behind(vec2 place) {
  vec2 at = u_corner + u_across * place.x + u_down * place.y;
  vec2 uv = clamp(at, vec2(0.5), u_texture - 0.5) / u_texture;
#ifdef IMPELLER_TARGET_OPENGLES
  uv.y = 1.0 - uv.y;
#endif
  return texture(u_backdrop, uv).rgb;
}

/// The very soft average around a place: 24 reads at the middles of equal shares of a Gaussian.
vec3 wide(vec2 place, float sigma) {
  vec3 sum = vec3(0.0);
  vec2 turn = vec2(1.0, 0.0);
  for (int i = 0; i < 24; i++) {
    float reach = sigma * sqrt(-2.0 * log(1.0 - (float(i) + 0.5) / 24.0));
    sum += behind(place + turn * reach);
    turn = mat2(-0.73736888, 0.67549029, -0.67549029, -0.73736888) * turn; // the golden angle
  }
  return sum / 24.0;
}

/// Mean luma of the backdrop below small glass and a margin around it. Computed once into `mean` in
/// main and shared by colour, tint and shadow of the part. The reads lie on a golden ratio lattice.
float average(float side) {
  float margin = GLASS_SMALL_MARGIN * side;
  float sum = 0.0;
  for (int i = 0; i < 34; i++) {
    vec2 share = vec2((float(i) + 0.5) / 34.0, fract(float(i) * 0.61803399 + 0.5));
    sum += luma(behind(share * (u_size + 2.0 * margin) - margin));
  }
  return sum / 34.0;
}

vec3 smallColor(vec3 near, float mean) {
  float tone = mix(glassSmallToneLight(mean), glassSmallToneDark(mean), u_dark) +
      mix(GLASS_SMALL_LUMA_LIGHT, GLASS_SMALL_LUMA_DARK_BLACK * (1.0 - mean), u_dark) * (luma(near) - mean);
  float chroma = mix(GLASS_SMALL_CHROMA_LIGHT, GLASS_SMALL_CHROMA_DARK, u_dark) +
      mix(GLASS_SMALL_CHROMA_SLOPE_LIGHT, GLASS_SMALL_CHROMA_SLOPE_DARK, u_dark) * mean;
  return tone + chroma * (near - luma(near));
}

vec3 largeColor(vec3 near, vec3 far, float side) {
  float share = between(side, GLASS_LARGE_SIDE_A, GLASS_LARGE_SIDE_B);
  vec4 light = mix(
      vec4(GLASS_LARGE_LIFT_LIGHT_A, GLASS_LARGE_LUMA_LIGHT_A, GLASS_LARGE_BEND_LIGHT_A, GLASS_LARGE_WIDE_LUMA_LIGHT_A),
      vec4(GLASS_LARGE_LIFT_LIGHT_B, GLASS_LARGE_LUMA_LIGHT_B, GLASS_LARGE_BEND_LIGHT_B, GLASS_LARGE_WIDE_LUMA_LIGHT_B),
      share);
  vec4 dark = mix(
      vec4(GLASS_LARGE_LIFT_DARK_A, GLASS_LARGE_LUMA_DARK_A, GLASS_LARGE_BEND_DARK_A, GLASS_LARGE_WIDE_LUMA_DARK_A),
      vec4(GLASS_LARGE_LIFT_DARK_B, GLASS_LARGE_LUMA_DARK_B, GLASS_LARGE_BEND_DARK_B, GLASS_LARGE_WIDE_LUMA_DARK_B),
      share);
  vec2 chroma = mix(
      mix(vec2(GLASS_LARGE_CHROMA_LIGHT_A, GLASS_LARGE_WIDE_CHROMA_LIGHT_A),
          vec2(GLASS_LARGE_CHROMA_LIGHT_B, GLASS_LARGE_WIDE_CHROMA_LIGHT_B), share),
      mix(vec2(GLASS_LARGE_CHROMA_DARK_A, GLASS_LARGE_WIDE_CHROMA_DARK_A),
          vec2(GLASS_LARGE_CHROMA_DARK_B, GLASS_LARGE_WIDE_CHROMA_DARK_B), share),
      u_dark);
  float tone = luma(near), around = luma(far);
  return dot(mix(light, dark, u_dark), vec4(1.0, tone, tone * tone, around)) +
      chroma.x * (near - tone) + chroma.y * (far - around);
}

/// How much less deep the outline of the system lies beside a corner than a circular one.
float bump(float size, float from) {
  float off = ((0.5 * size - abs(from)) / u_radius - GLASS_CORNER_SINK_AT) / GLASS_CORNER_SINK_WIDTH;
  float near = max(0.0, 1.0 - off * off);
  float room = unit((0.5 * size / u_radius - 1.0) / (GLASS_CORNER_SINK_AT + GLASS_CORNER_SINK_WIDTH - 1.0));
  return room * near * near;
}

/// Opaque fill of tinted regular glass at rest (`tintFill` in optics.mjs).
vec3 tintGlass(vec3 tint, float mean, bool small) {
  if (u_dark > 0.5) return tint;
  float most = max(tint.r, max(tint.g, tint.b));
  float low = min(tint.r, min(tint.g, tint.b));
  float saturation = most > 0.0 ? 1.0 - low / most : 0.0;
  float shade = GLASS_TINT_SHADE_LIGHT * min(1.0, GLASS_TINT_SHADE_CHROMA * saturation);
  float fade = small ? between(mean, GLASS_TINT_SHADE_SMALL_FROM, GLASS_TINT_SHADE_SMALL_TO) : 1.0;
  return tint * (1.0 - shade * fade * (1.0 - mean));
}

float rise(float x) { // of a Gaussian, from 0 to 1
  float a = abs(x) * 0.70710678;
  float t = 1.0 + (0.278393 + (0.230389 + (0.000972 + 0.078108 * a) * a) * a) * a;
  float tail = 0.5 / (t * t * t * t);
  return x < 0.0 ? tail : 1.0 - tail;
}

/// The part, grown on every side, moved down and blurred: exact across, summed over 6 strips down.
float cover(vec2 from, float sigma, float down, float grow) {
  vec2 half_ = 0.5 * u_size + grow;
  float radius = u_radius + grow;
  from.y -= down;
  float top = max(-half_.y, from.y - 3.0 * sigma), bottom = min(half_.y, from.y + 3.0 * sigma);
  if (bottom <= top) return 0.0;
  float height = (bottom - top) / 6.0, sum = 0.0;
  for (int i = 0; i < 6; i++) {
    float y = top + (float(i) + 0.5) * height;
    float in_ = max(0.0, abs(y) - half_.y + radius);
    float reach = half_.x - radius + sqrt(max(0.0, radius * radius - in_ * in_));
    float off = (y - from.y) / sigma;
    sum += (rise((from.x + reach) / sigma) - rise((from.x - reach) / sigma)) * exp(-0.5 * off * off);
  }
  return sum * height / (sigma * 2.50662827);
}

/// How much black small glass lays over the backdrop under full shadow.
float smallShadow(float mean) {
  if (u_dark > 0.5) return GLASS_SHADOW_SMALL_DARK;
  if (mean > GLASS_SHADOW_SMALL_LIGHT_TO) return GLASS_SHADOW_SMALL_LIGHT_WHITE;
  return mix(GLASS_SHADOW_SMALL_LIGHT, GLASS_SHADOW_SMALL_LIGHT_HIGH,
      between(mean, GLASS_SHADOW_SMALL_LIGHT_FROM, GLASS_SHADOW_SMALL_LIGHT_TO));
}

void main() {
  float turn = u_across.x * u_down.y - u_down.x * u_across.y;
  vec2 at = FlutterFragCoord().xy - u_corner;
  vec2 place = vec2(at.x * u_down.y - at.y * u_down.x, at.y * u_across.x - at.x * u_across.y) / turn;
  float side = min(u_size.x, u_size.y);
  vec2 half_ = 0.5 * u_size, from = place - half_;

  // Depth below the edge and the direction out of the shape.
  vec2 q = abs(from) - half_ + u_radius;
  vec2 past = max(q, vec2(0.0));
  float depth = u_radius - length(past) - min(max(q.x, q.y), 0.0);
  vec2 away = q.x > 0.0 && q.y > 0.0 ? normalize(past)
      : q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  away *= vec2(from.x < 0.0 ? -1.0 : 1.0, from.y < 0.0 ? -1.0 : 1.0);
  if (u_radius > 0.0)
    depth -= GLASS_CORNER_SINK * u_radius *
        (bump(u_size.x, from.x) * abs(away.y) + bump(u_size.y, from.y) * abs(away.x));
  float inside = unit(depth * sqrt(abs(turn)) + 0.5);

  bool tinted = u_clear < 0.5 && u_tinted > 0.5;
  bool frosted = u_frosted > 0.5;
  bool small = u_clear < 0.5 && !frosted && side < GLASS_TURN_SIDE;
  float mean = small || (tinted && u_dark < 0.5) ? average(side) : 0.0;
  vec4 outside = vec4(0.0);
  if (inside < 1.0 && u_clear < 0.5) {
    // Colour is multiplied by alpha: what is left of the sharp backdrop shows through.
    float amount = frosted
        ? cover(from, GLASS_FROSTED_SHADOW_BLUR, GLASS_FROSTED_SHADOW_DOWN, 0.0)
        : cover(from, GLASS_SHADOW_BLUR, GLASS_SHADOW_DOWN, GLASS_SHADOW_GROW);
    if (frosted) {
      // The line lies over the shadow. Both are black, so together they leave the product.
      float line = unit((depth + GLASS_RIM_WIDTH) * sqrt(abs(turn)) + 0.5);
      outside.a = 1.0 - (1.0 - mix(GLASS_FROSTED_SHADOW_LIGHT, GLASS_FROSTED_SHADOW_DARK, u_dark) * amount) *
          (1.0 - mix(GLASS_FROSTED_LINE_LIGHT, GLASS_FROSTED_LINE_DARK, u_dark) * line);
    } else if (small) {
      outside.a = smallShadow(mean) * amount;
    } else {
      vec2 kind = mix(vec2(GLASS_SHADOW_COVER_LIGHT, GLASS_SHADOW_WIDE_LIGHT),
          vec2(GLASS_SHADOW_COVER_DARK, GLASS_SHADOW_WIDE_DARK), u_dark);
      if (kind.x * amount > 0.002)
        outside = amount * vec4(kind.y * wide(place, GLASS_WIDE_BLUR * side), kind.x);
    }
  }
  if (inside <= 0.0) {
    color = outside;
    return;
  }

  float zone = min(GLASS_LENS_ZONE_MAX, mix(GLASS_LENS_ZONE_REGULAR, GLASS_LENS_ZONE_CLEAR, u_clear) * side);
  float reach = min(GLASS_LENS_REACH_MAX, mix(GLASS_LENS_REACH_REGULAR, GLASS_LENS_REACH_CLEAR, u_clear) * side);
  float edge = unit(1.0 - depth / zone);
  vec2 inward = -away;
  if (u_clear < 0.5 && !small) {
    inward -= GLASS_LENS_PULL * from / half_;
    inward /= max(length(inward), 0.0001);
  }
  if (frosted) reach = 0.0;
  vec3 near = behind(place + inward * reach * (1.0 - sqrt(1.0 - edge * edge)));

  vec3 glass;
  if (tinted) {
    glass = tintGlass(u_tint, mean, small);
  } else if (u_clear > 0.5) {
    glass = GLASS_CLEAR_LIFT + GLASS_CLEAR_GAIN * near;
  } else if (small) {
    // It keeps the scheme over every backdrop, because the content above cannot turn with it.
    glass = smallColor(near, mean);
  } else {
    glass = largeColor(near, wide(place, GLASS_WIDE_BLUR * side), side);
  }
  glass = clamp(glass, 0.0, 1.0);

  if (frosted && depth < GLASS_RIM_WIDTH) {
    vec3 of = mix(vec3(GLASS_FROSTED_RIM_LIGHT_LIFT, GLASS_FROSTED_RIM_LIGHT_LUMA, GLASS_FROSTED_RIM_LIGHT_CHROMA),
        vec3(GLASS_FROSTED_RIM_DARK_LIFT, GLASS_FROSTED_RIM_DARK_LUMA, GLASS_FROSTED_RIM_DARK_CHROMA), u_dark);
    float level = luma(glass);
    glass = clamp(of.x + of.y * level + of.z * (glass - level), 0.0, 1.0);
  }
  float strength = frosted ? 0.0 : glassRim(max(depth, 0.0), away, GLASS_RIM_ANGLE);
  if (strength > 0.0) {
    vec3 light;
    if (tinted) {
      light = u_dark > 0.5 ? glassRimTintDark(glass) : glassRimClear(glass);
    } else if (u_clear > 0.5) {
      light = glassRimClear(near);
    } else {
      vec3 beyond = behind(place + away * (small ? GLASS_RIM_OUTSIDE_SMALL * side : GLASS_RIM_OUTSIDE_LARGE));
      light = u_dark > 0.5 ? glassRimDark(glass, beyond) : glassRimLight(glass, beyond);
    }
    glass = clamp(mix(glass, light, strength), 0.0, 1.0);
  }
  if (u_pressed > 0.5) {
    // Measured light of a held control (TOUCH in touch.ts, touchWhite): per-channel shares of white
    // over the resting fill, and for a tint the brighter fill under it, the 1 px rim left clear.
    float longSide = max(u_size.x, u_size.y);
    float spotStrength = 1.0 - 0.7 * between(longSide, 82.0, 154.0);
    float spotR = max(min(0.75 * side, 80.0), 1.0);
    float r = length(place - u_spot) / spotR;
    float bell = spotStrength * exp(-(r * r) / 2.42); // 2 * TOUCH.bell^2
    float even = tinted ? 0.0 : (u_dark > 0.5 ? 0.085 : 0.265);
    vec3 base = tinted ? min(u_tint * 1.125, vec3(1.0)) : glass;
    if (tinted) glass = mix(glass, base, step(1.0, depth));
    vec3 share = vec3(even) + bell * (0.37 - 0.15 * base * base);
    float opacity = clamp(max(share.r, max(share.g, share.b)), 0.0, 1.0);
    vec3 spotColor = opacity > 0.0001 ? base + (share / opacity) * (1.0 - base) : vec3(1.0);
    glass = clamp(mix(glass, spotColor, opacity), 0.0, 1.0);
  }
  color = mix(outside, vec4(glass, 1.0), inside);
}
