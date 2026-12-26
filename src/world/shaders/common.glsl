// Shared by every world material: light, shadow, wind and haze.
uniform sampler2D uField;
uniform sampler2D uNoise;
uniform highp sampler2D uShadow; // plain depth; compared by hand, see shadowMap()
uniform mat4 uShadowMatrix;
uniform vec3 uSun;
uniform float uTime;
uniform float uWind;

uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec4 uHazeFar;   // colour, density
uniform vec4 uHazeSun;   // colour, density when looking at the sun
uniform float uWet;      // 0 dry, 1 soaked

#define SUN_LIGHT uSunLight
#define SKY_LIGHT uSkyLight
const vec2 WIND_DIR = vec2(0.83, 0.56);

vec4 fieldAt(vec2 xz) {
  return texture(uField, xz / (2.0 * FIELD_HALF) + 0.5);
}

vec3 fieldNormal(vec4 f) {
  return vec3(f.y, sqrt(max(0.05, 1.0 - f.y * f.y - f.z * f.z)), f.z);
}

// Broad, slowly drifting shade from the cumulus, so light falls across the hills in bands.
float cloudShade(vec2 xz) {
  float n = texture(uNoise, xz * 0.0052 + vec2(0.13, 0.42) - WIND_DIR * uTime * 0.0004).r;
  return mix(0.1, 1.0, smoothstep(0.44, 0.58, n));
}

// A soft-edged depth comparison over four texels. The built-in shadow sampler does the same job,
// but reading one while placing vertices crashes some Direct3D drivers.
float shadowMap(vec3 c) {
  ivec2 last = textureSize(uShadow, 0) - 1;
  vec2 at = c.xy * vec2(last + 1) - 0.5;
  ivec2 i = ivec2(floor(at));
  vec2 f = at - vec2(i);
  ivec2 a = clamp(i, ivec2(0), last);
  ivec2 b = clamp(i + 1, ivec2(0), last);
  vec4 depth = vec4(
    texelFetch(uShadow, a, 0).r,
    texelFetch(uShadow, ivec2(b.x, a.y), 0).r,
    texelFetch(uShadow, ivec2(a.x, b.y), 0).r,
    texelFetch(uShadow, b, 0).r
  );
  vec4 lit = step(vec4(c.z), depth);
  return mix(mix(lit.x, lit.y, f.x), mix(lit.z, lit.w, f.x), f.y);
}

// The shadows of trees and other solid things, without the clouds.
float solidShadowAt(vec3 p) {
  vec3 c = (uShadowMatrix * vec4(p, 1.0)).xyz;
  if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;
  return shadowMap(c);
}

float shadowAt(vec3 p) {
  return solidShadowAt(p) * cloudShade(p.xz);
}

// How much a slope of this normal catches the low sun.
float slopeLight(vec3 n) {
  return smoothstep(0.02, 0.42, dot(n, uSun));
}

// Gusts roll across the field; fine turbulence rides on top.
vec2 windAt(vec2 xz) {
  float gust = texture(uNoise, xz * 0.009 - WIND_DIR * uTime * 0.035).r;
  float ripple = texture(uNoise, xz * 0.05 - WIND_DIR * uTime * 0.11).g;
  return WIND_DIR * uWind * (smoothstep(0.3, 0.85, gust) * 0.95 + (ripple - 0.4) * 0.5);
}

// x: dryness, y: height, z: stemminess
vec3 meadowAt(vec2 xz) {
  float broad = texture(uNoise, xz * 0.0085).r;
  float mid = texture(uNoise, xz * 0.031 + 0.37).r;
  float fine = texture(uNoise, xz * 0.12 + 0.11).g;
  float dry = smoothstep(0.50, 0.92, broad * 0.5 + mid * 0.35 + fine * 0.22);
  float tall = 0.55 + 0.75 * smoothstep(0.25, 0.75, mid * 0.6 + fine * 0.45);
  float stems = smoothstep(0.46, 0.62, texture(uNoise, xz * 0.012 + 0.61).r);
  return vec3(dry, tall, stems);
}

vec3 grassAlbedo(float dry, float tip) {
  vec3 green = mix(vec3(0.016, 0.034, 0.006), vec3(0.052, 0.076, 0.019), tip);
  vec3 straw = mix(vec3(0.036, 0.036, 0.013), vec3(0.185, 0.146, 0.078), tip);
  return mix(green, straw, dry);
}

// Warm in-scatter around the sun, thin blue-grey air elsewhere.
vec3 haze(vec3 color, vec3 p) {
  vec3 ray = p - cameraPosition;
  float dist = length(ray);
  float toward = max(dot(ray / dist, uSun), 0.0);
  float glow = pow(toward, 7.0);
  float amount = 1.0 - exp(-dist * mix(uHazeFar.w, uHazeSun.w, glow));
  return mix(color, mix(uHazeFar.rgb, uHazeSun.rgb, glow), amount);
}
