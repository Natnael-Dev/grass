#include <grass_common>
in vec3 vWorld;
in vec3 vNormal;
out vec4 outColor;

float shadowSoft(vec3 p) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) - 0.5;
    s += shadowAt(p + vec3(o.x, 0.0, o.y) * 0.22);
  }
  return s * 0.25;
}

float earthHeight(vec2 xz) {
  vec2 warped = xz + (texture(uNoise, xz * 0.19).rg - 0.5) * 0.24;
  float clods = texture(uNoise, warped * vec2(0.3, 0.41)).b;
  float pebbles = texture(uNoise, warped * 0.71 + 0.3).b;
  float dust = texture(uNoise, xz * 0.27).g;
  return smoothstep(0.0, 0.55, clods) * 0.4 + pebbles * 0.25 + dust * 0.75;
}

void main() {
  vec2 xz = vWorld.xz;
  vec3 view = normalize(vWorld - cameraPosition);
  float dist = distance(vWorld, cameraPosition);
  vec3 n = normalize(vNormal);
  float inField = step(max(abs(xz.x), abs(xz.y)), FIELD_HALF - 1.0);
  float bare = fieldAt(xz).w * inField;
  bare = smoothstep(0.25, 0.75, bare + (texture(uNoise, xz * 0.35).g - 0.5) * 0.7 * step(0.02, bare));

  float lit = shadowSoft(vWorld + uSun * 0.12 + vec3(0.0, 0.05, 0.0)) * slopeLight(n);
  float through = pow(max(dot(view, uSun), 0.0), 3.0);

  // Under and beyond the blades: thatch up close, the average look of grass far away.
  vec3 meadow = meadowAt(xz);
  float grain = texture(uNoise, xz * 0.055).g * 0.6 + texture(uNoise, xz * vec2(0.31, 0.17)).g * 0.4;
  float far = smoothstep(6.0, 55.0, dist);
  float tip = mix(0.12, 0.62, far) * mix(0.55, 1.4, grain);
  vec3 grass = grassAlbedo(clamp(meadow.x * 0.75 + (grain - 0.45) * 0.55, 0.0, 1.0), tip);
  vec3 grassLight = SUN_LIGHT * lit * mix(0.12, 1.0, far) * (0.26 + 0.5 * through * vec3(1.0, 0.92, 0.6));
  grassLight += SKY_LIGHT * mix(0.4, 0.95, far);
  vec3 color = grass * grassLight;

  if (bare > 0.01) {
    float e = 0.035;
    float h = earthHeight(xz);
    vec2 slope = vec2(earthHeight(xz + vec2(e, 0.0)) - h, earthHeight(xz + vec2(0.0, e)) - h) / e;
    float detail = 1.0 - smoothstep(12.0, 50.0, dist);
    vec3 en = normalize(n - vec3(slope.x, 0.0, slope.y) * 0.075 * detail);
    vec3 earth = mix(vec3(0.075, 0.046, 0.026), vec3(0.24, 0.155, 0.092), h * 0.85);
    float sunOn = max(dot(en, uSun), 0.0);
    vec3 earthColor = earth * (SUN_LIGHT * lit * sunOn * 0.75 + SKY_LIGHT * (0.45 + 0.4 * h));
    color = mix(color, earthColor, bare);
  }
  outColor = vec4(haze(color, vWorld), 1.0);
}
