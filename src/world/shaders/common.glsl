// Shared by every world material: light, shadow, wind and haze.
uniform sampler2D uField;
uniform sampler2D uNoise;
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowMatrix;
uniform vec3 uSun;
uniform float uTime;
uniform float uWind;

const vec3 SUN_LIGHT = vec3(3.5, 2.5, 1.3);
const vec3 SKY_LIGHT = vec3(0.27, 0.31, 0.20);
const vec2 WIND_DIR = vec2(0.83, 0.56);

vec4 fieldAt(vec2 xz) {
  return texture(uField, xz / (2.0 * FIELD_HALF) + 0.5);
}

vec3 fieldNormal(vec4 f) {
  return vec3(f.y, sqrt(max(0.05, 1.0 - f.y * f.y - f.z * f.z)), f.z);
}

float shadowAt(vec3 p) {
  vec3 c = (uShadowMatrix * vec4(p, 1.0)).xyz;
  if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;
  return textureLod(uShadow, c, 0.0);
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
  float dry = smoothstep(0.46, 0.86, broad * 0.5 + mid * 0.35 + fine * 0.22);
  float tall = 0.55 + 0.75 * smoothstep(0.25, 0.75, mid * 0.6 + fine * 0.45);
  float stems = smoothstep(0.5, 0.66, texture(uNoise, xz * 0.012 + 0.61).r);
  return vec3(dry, tall, stems);
}

vec3 grassAlbedo(float dry, float tip) {
  vec3 green = mix(vec3(0.016, 0.034, 0.006), vec3(0.058, 0.096, 0.018), tip);
  vec3 straw = mix(vec3(0.036, 0.036, 0.013), vec3(0.23, 0.175, 0.082), tip);
  return mix(green, straw, dry);
}

// Warm in-scatter around the sun, thin blue-grey air elsewhere.
vec3 haze(vec3 color, vec3 p) {
  vec3 ray = p - cameraPosition;
  float dist = length(ray);
  float toward = max(dot(ray / dist, uSun), 0.0);
  float glow = pow(toward, 7.0);
  float amount = 1.0 - exp(-dist * mix(0.0007, 0.0042, glow));
  return mix(color, mix(vec3(0.10, 0.125, 0.11), vec3(0.72, 0.54, 0.30), glow), amount);
}
