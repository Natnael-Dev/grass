uniform sampler2D uClouds;
uniform vec3 uSun;
uniform float uTime;
uniform vec3 uSkyTint;
uniform vec3 uGlowTint;
uniform float uNight;
uniform float uRain;
uniform float uRainbow;
in vec3 vRay;
out vec4 outColor;

void main() {
  vec3 ray = normalize(vRay);
  float up = max(ray.y, 0.0);
  float toward = dot(ray, uSun);
  float side = toward * 0.5 + 0.5;

  vec3 zenith = vec3(0.032, 0.064, 0.145);
  vec3 middle = vec3(0.082, 0.133, 0.225);
  vec3 low = vec3(0.24, 0.30, 0.37);
  vec3 sky = mix(low, middle, smoothstep(0.0, 0.2, up));
  sky = mix(sky, zenith, smoothstep(0.12, 0.75, up));
  // Toward the sun the blue washes out into a pale, faintly peach glare.
  float veil = pow(side, 5.0);
  vec3 warm = mix(vec3(1.05, 0.90, 0.66), vec3(0.42, 0.43, 0.49), smoothstep(0.0, 0.42, up));
  sky = mix(sky, warm, veil * 0.85);

  float azimuth = atan(ray.z, ray.x) / 6.2831853 + uTime * 0.000025;
  float v = pow(min(asin(up) / 1.3962634, 1.0), 0.6);
  // Gradients from the unwrapped ray avoid a seam where atan jumps.
  vec2 gx = vec2(length(dFdx(ray.xz)) / 6.2831853, dFdx(v) * 0.5);
  vec2 gy = vec2(length(dFdy(ray.xz)) / 6.2831853, dFdy(v) * 0.5);
  v = clamp(v, 0.002, 0.996);
  float lit = textureGrad(uClouds, vec2(azimuth, 0.5 + v * 0.5), gx, gy).r;
  float cover = textureGrad(uClouds, vec2(azimuth, v * 0.5), gx, gy).r;
  lit = lit / max(cover, 0.25);
  vec3 bright = mix(vec3(0.84, 0.80, 0.74), vec3(1.25, 1.08, 0.86), veil);
  vec3 shade = mix(vec3(0.17, 0.20, 0.26), vec3(0.42, 0.40, 0.41), veil);
  vec3 cloud = mix(shade, bright, clamp(lit * 1.12, 0.0, 1.0));
  cloud = mix(cloud, mix(low, warm, veil), 0.35 * smoothstep(0.12, 0.0, up));
  sky = mix(sky, cloud, clamp(cover * 1.08, 0.0, 1.0) * mix(1.0, 0.45, veil));

  // Rain closes the sky into one soft grey ceiling.
  vec3 overcast = mix(vec3(0.34, 0.37, 0.40), vec3(0.15, 0.17, 0.20), smoothstep(0.0, 0.7, up)) * (0.75 + 0.5 * lit * cover);
  sky = mix(sky, overcast, uRain * 0.88);
  sky *= uSkyTint;

  if (uNight > 0.0) {
    vec3 cell = ray * 150.0;
    vec3 id = floor(cell);
    float pick = fract(sin(dot(id, vec3(12.99, 78.23, 37.72))) * 43758.5453);
    float star = smoothstep(0.32, 0.0, length(fract(cell) - 0.5)) * step(0.982, pick);
    star *= 0.7 + 0.3 * sin(uTime * 2.0 + pick * 900.0);
    sky += vec3(0.75, 0.85, 1.0) * star * fract(pick * 571.0) * 0.9 * uNight * smoothstep(0.02, 0.25, up) * (1.0 - cover) * (1.0 - uRain);
  }
  // A primary bow sits 42 degrees around the point opposite the sun, a faint second one at 51.
  float bow = degrees(acos(clamp(-toward, -1.0, 1.0)));
  vec3 hue = clamp(abs(fract((42.6 - bow) / 2.9 * 0.78 + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  float band = smoothstep(39.4, 40.4, bow) * smoothstep(42.9, 42.0, bow);
  float outer = smoothstep(50.0, 51.0, bow) * smoothstep(53.5, 52.0, bow) * 0.22;
  sky += (hue * band * 0.15 + hue.bgr * outer * 0.15 + vec3(0.03) * smoothstep(42.0, 30.0, bow)) * uRainbow * smoothstep(0.0, 0.05, up);

  float disc = smoothstep(0.99955, 0.9998, toward);
  sky += vec3(1.5, 1.18, 0.72) * uGlowTint * (pow(max(toward, 0.0), 48.0) * 1.1 + pow(max(toward, 0.0), 700.0) * 5.0);
  sky += vec3(1.0, 0.86, 0.6) * uGlowTint * disc * 40.0;
  // Alpha 0 marks open sky for the light-shaft pass.
  outColor = vec4(sky, 0.0);
}
