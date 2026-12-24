#include <flutter/runtime_effect.glsl>
uniform vec2 u_size;     // set by the engine: size of the bound texture
uniform vec4 u_part;     // part box: left, top, width, height, in texture pixels
uniform float u_radius;
uniform float u_mode;    // 1 = print the texture coordinate as a colour
uniform sampler2D u_backdrop;
out vec4 color;
vec4 at(vec2 p) {
  vec2 uv = p / u_size;
#ifdef IMPELLER_TARGET_OPENGLES
  uv.y = 1.0 - uv.y;
#endif
  return texture(u_backdrop, uv);
}
void main() {
  vec2 p = FlutterFragCoord().xy;
  if (u_mode > 0.5) { color = vec4(p / u_size, 0.0, 1.0); return; }
  vec2 half_ = u_part.zw * 0.5, c = u_part.xy + half_, q = abs(p - c) - half_ + u_radius;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_radius;
  vec4 behind = at(p);
  if (d > 0.0) {                     // outside the box: rim light, then shadow
    float shadow = 0.55 * exp(-d / 14.0);
    vec3 rim = vec3(1.0, 0.2, 0.2) * step(d, 4.0);
    color = vec4(d < 4.0 ? rim : behind.rgb * (1.0 - shadow), 1.0);
    return;
  }
  float bend = 1.0 - smoothstep(0.0, 40.0, -d);
  color = vec4(at(p - normalize(p - c + 0.001) * bend * bend * 44.0).rgb * 0.9 + 0.1, 1.0);
}
