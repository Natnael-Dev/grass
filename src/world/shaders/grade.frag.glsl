uniform sampler2D uScene;
uniform sampler2D uShafts;
uniform float uShaftPower;
uniform float uFade;
uniform float uExposure;
uniform float uSaturation;
uniform vec3 uShaftTint;
uniform float uAspect;
in vec2 vUv;
out vec4 outColor;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 color = texture(uScene, vUv).rgb;
  float shafts = texture(uShafts, vUv).r * uShaftPower;
  color += uShaftTint * shafts;
  vec2 c = (vUv - 0.5) * vec2(min(uAspect, 1.6) / 1.6, 1.0);
  color *= 1.0 - 0.5 * smoothstep(0.12, 0.95, dot(c, c) * 2.0);
  color = aces(color * uExposure);
  color = pow(color, vec3(1.0 / 2.2));
  color = mix(vec3(dot(color, vec3(0.3, 0.59, 0.11))), color, uSaturation);
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  outColor = vec4(clamp(color + grain / 160.0, 0.0, 1.0) * uFade, 1.0);
}
