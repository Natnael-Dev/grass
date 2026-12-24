#include <grass_common>
in vec2 vUv;
in vec3 vWorld;
in vec3 vNormal;
in float vLit;
out vec4 outColor;

float barkHeight(vec2 uv) {
  float warp = texture(uNoise, uv * vec2(1.0, 0.11)).r;
  float ridges = texture(uNoise, vec2(uv.x * 2.0 + warp * 0.24, uv.y * 0.075)).g;
  float plates = texture(uNoise, vec2(uv.x * 1.0 + warp * 0.12, uv.y * 0.1)).b;
  return ridges * 0.65 + smoothstep(0.0, 0.5, plates) * 0.5;
}

void main() {
  #ifdef DEPTH_PASS
    outColor = vec4(1.0);
  #else
    vec3 view = normalize(vWorld - cameraPosition);
    vec3 n = normalize(vNormal);
    float h = barkHeight(vUv);
    vec3 tangent = normalize(cross(vec3(0.0, 1.0, 0.0), n));
    float dx = barkHeight(vUv + vec2(0.008, 0.0)) - h;
    float dy = barkHeight(vUv + vec2(0.0, 0.03)) - h;
    n = normalize(n - tangent * dx * 5.0 - vec3(0.0, dy * 1.3, 0.0));
    float lit = shadowAt(vWorld + normalize(vNormal) * 0.12 + uSun * 0.35);
    vec3 albedo = mix(vec3(0.028, 0.012, 0.007), vec3(0.2, 0.082, 0.04), smoothstep(0.2, 0.95, h));
    vec3 light = SUN_LIGHT * lit * max(dot(n, uSun), 0.0) * 0.85;
    light += SKY_LIGHT * (0.42 + 0.25 * n.y) * smoothstep(0.1, 0.8, h);
    float rim = pow(1.0 - abs(dot(normalize(vNormal), view)), 3.0) * pow(max(dot(view, uSun), 0.0), 3.0);
    outColor = vec4(haze(albedo * (light + SUN_LIGHT * lit * rim * 0.5), vWorld), 1.0);
  #endif
}
