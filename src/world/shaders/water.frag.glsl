#include <grass_common>
uniform sampler2D uMirror;
uniform float uMirrored;   // 0 when the reflection is not being drawn
uniform float uRain;
uniform vec4 uRings[RINGS]; // x, z, start time, strength
in vec3 vWorld;
in vec4 vClip;
out vec4 outColor;

float swell(vec2 p) {
  float a = texture(uNoise, p * 0.11 - WIND_DIR * uTime * 0.020).g;
  float b = texture(uNoise, p * 0.23 + vec2(0.3, -0.2) * uTime * 0.045).g;
  return a * 0.6 + b * 0.4;
}

vec2 ring(vec2 from, float age, float reach) {
  float d = length(from);
  float wave = sin((d - age * 0.9) * 26.0) * exp(-abs(d - age * 0.9) * 5.0) * max(0.0, 1.0 - age / reach);
  return from / max(d, 0.02) * wave;
}

void main() {
  vec2 xz = vWorld.xz;
  float depth = vWorld.y - fieldAt(xz).x;
  if (depth < 0.0) discard;
  vec3 ray = vWorld - cameraPosition;
  float dist = length(ray);
  vec3 view = ray / dist;

  float e = 0.06;
  float h = swell(xz);
  vec2 slope = (vec2(swell(xz + vec2(e, 0.0)), swell(xz + vec2(0.0, e))) - h) / e;
  slope *= 0.012 + 0.022 * length(windAt(xz));
  for (int i = 0; i < RINGS; i++) {
    float age = uTime - uRings[i].z;
    if (age < 3.0) slope += ring(xz - uRings[i].xy, age, 3.0) * uRings[i].w * 0.25;
  }
  if (uRain > 0.01) {
    // One drop per cell, each on its own clock.
    for (int k = 0; k < 2; k++) {
      vec2 g = xz * (2.6 + float(k) * 1.3) + float(k) * 7.3;
      vec2 id = floor(g);
      vec4 r = texture(uNoise, (id + 0.5) / 256.0);
      float clock = uTime * 1.3 + r.a * 9.0;
      vec4 q = texture(uNoise, (id + 0.5 + floor(clock) * 13.0) / 256.0);
      slope += ring((fract(g) - 0.3 - 0.4 * q.ar) * 0.4, fract(clock) * 0.35, 0.35) * 0.16 * uRain;
    }
  }
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

  float facing = max(dot(-view, n), 0.0);
  float fresnel = 0.025 + 0.975 * pow(1.0 - facing, 5.0);
  vec2 uv = vClip.xy / vClip.w * 0.5 + 0.5;
  uv.y = 1.0 - uv.y;
  uv += n.xz * vec2(0.5, 1.1) / (1.0 + dist * 0.06);
  vec3 bounce = reflect(view, n);
  float toward = max(dot(bounce, uSun), 0.0);
  vec3 air = mix(SKY_LIGHT * 1.15, uHazeFar.rgb * 1.8, 0.35) + SUN_LIGHT * 0.22 * pow(toward, 5.0);
  vec3 sky = mix(air, min(texture(uMirror, clamp(uv, 0.003, 0.997)).rgb, vec3(6.0)), uMirrored);

  float lit = shadowAt(vWorld + uSun * 0.1);
  vec3 bed = vec3(0.075, 0.062, 0.034) * exp(-depth * vec3(3.2, 2.1, 2.9));
  vec3 body = (bed + vec3(0.010, 0.019, 0.012)) * (SUN_LIGHT * lit * 0.4 + SKY_LIGHT);
  vec3 color = mix(body, sky, fresnel);
  color += SUN_LIGHT * lit * pow(toward, 420.0) * 7.0;
  outColor = vec4(haze(color, vWorld), smoothstep(0.0, 0.09, depth));
}
