uniform sampler2D uClouds;
uniform vec3 uSun;
uniform float uTime;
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

  float disc = smoothstep(0.99955, 0.9998, toward);
  sky += vec3(1.5, 1.18, 0.72) * (pow(max(toward, 0.0), 48.0) * 1.1 + pow(max(toward, 0.0), 700.0) * 5.0);
  sky += vec3(1.0, 0.86, 0.6) * disc * 40.0;
  // Alpha 0 marks open sky for the light-shaft pass.
  outColor = vec4(sky, 0.0);
}
