// First pass: how much open, bright sky each low-res pixel sees near the sun.
uniform sampler2D uScene;
uniform vec2 uSunUv;
uniform float uAspect;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 s = texture(uScene, vUv);
  vec2 d = (vUv - uSunUv) * vec2(uAspect, 1.0);
  float open = clamp(1.0 - s.a, 0.0, 1.0);
  float r = length(d);
  outColor = vec4(open * (exp(-r * 9.0) * 0.75 + exp(-r * r * 900.0) * 2.4), 0.0, 0.0, 1.0);
}
