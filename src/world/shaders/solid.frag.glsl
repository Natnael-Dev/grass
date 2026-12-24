#include <grass_common>
#ifndef SHINE
  #define SHINE 0.03
#endif
in vec4 vColor;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vLocal;
out vec4 outColor;

void main() {
  vec3 view = normalize(vWorld - cameraPosition);
  vec3 n = normalize(vNormal);
  if (dot(n, view) > 0.0) n = -n;
  vec3 albedo = vColor.rgb;

  #ifdef GRAIN
    // Streaky grain for wood and fur, blotches for stone; both from the shared noise.
    vec2 uv = abs(n.y) > 0.6 ? vLocal.xz : vec2(vLocal.x + vLocal.z, vLocal.y);
    float coarse = texture(uNoise, uv * GRAIN).r;
    float fine = texture(uNoise, uv * GRAIN * vec2(5.0, 3.1)).g;
    albedo *= 0.45 + 0.65 * coarse + 0.5 * fine;
  #endif
  #ifdef MOSS
    float moss = smoothstep(0.35, 0.8, n.y + (texture(uNoise, vWorld.xz * 0.6).g - 0.5) * 1.3) * vColor.a;
    albedo = mix(albedo, vec3(0.045, 0.075, 0.016) * (0.6 + coarse), moss);
  #endif

  #ifdef FUR
    // Hairs lie along the body: long streaks over soft patches, bending the light as well.
    vec2 coat = vec2(vLocal.z * 0.16, vLocal.y + abs(vLocal.x) * 0.8) * FUR;
    float hair = texture(uNoise, coat).g;
    float next = texture(uNoise, coat + vec2(0.0, 0.012)).g;
    float patchy = texture(uNoise, vLocal.zy * FUR * 0.12).r;
    albedo *= (0.5 + 0.95 * hair) * (0.72 + 0.56 * patchy);
    n = normalize(n + vec3(0.0, (next - hair) * 2.6, 0.0));
  #endif

  float glow = vColor.a;
  #ifdef MOSS
    glow = 0.0;
  #endif
  float lit = shadowAt(vWorld + n * 0.03 + uSun * 0.12);
  float facing = dot(n, uSun);
  float through = pow(max(dot(view, uSun), 0.0), 2.0);
  vec3 light = SUN_LIGHT * lit * (max(facing, 0.0) * 0.8 + glow * (0.22 + 0.4 * max(-facing, 0.0) + 0.3 * through));
  light += SKY_LIGHT * (0.72 + 0.42 * n.y);
  vec3 color = albedo * light * (1.0 - 0.25 * uWet);

  #ifdef ANIMAL
    // Fur and feathers catch a soft edge of light.
    float rim = pow(1.0 - abs(dot(n, view)), 3.0);
    color += albedo * (SUN_LIGHT * lit * through * 0.8 + SKY_LIGHT * 0.5) * rim;
  #endif
  vec3 halfway = normalize(uSun - view);
  color += SUN_LIGHT * lit * pow(max(dot(n, halfway), 0.0), 60.0) * (SHINE + 0.25 * uWet);
  outColor = vec4(haze(color, vWorld), 1.0);
}
