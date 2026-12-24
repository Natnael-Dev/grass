#include <grass_common>
uniform sampler2D uTrees;
in vec2 vUv;
in vec3 vWorld;
in float vTint;
out vec4 outColor;
void main() {
  vec4 tex = texture(uTrees, vUv);
  float a = (tex.a - 0.45) / max(fwidth(tex.a), 1e-3) + 0.5;
  if (a < 0.5 * float(1 - COVERAGE) + 0.02) discard;
  vec3 view = normalize(vWorld - cameraPosition);
  float away = smoothstep(0.35, -0.9, dot(view, uSun));
  vec3 light = SKY_LIGHT * 0.5 + SUN_LIGHT * (0.02 + 0.13 * away * tex.r);
  vec3 albedo = mix(vec3(0.030, 0.042, 0.012), vec3(0.055, 0.056, 0.018), vTint) * (0.45 + tex.r);
  outColor = vec4(haze(albedo * light, vWorld), clamp(a, 0.0, 1.0));
}
