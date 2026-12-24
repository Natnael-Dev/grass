// Smears the mask away from the sun. Run twice with a growing reach for long smooth shafts.
uniform sampler2D uMask;
uniform vec2 uSunUv;
uniform float uReach;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 stride = (uSunUv - vUv) * uReach / 10.0;
  float sum = 0.0;
  float weight = 0.0;
  float w = 1.0;
  vec2 uv = vUv;
  for (int i = 0; i < 10; i++) {
    sum += texture(uMask, uv).r * w;
    weight += w;
    w *= 0.93;
    uv += stride;
  }
  outColor = vec4(sum / weight, 0.0, 0.0, 1.0);
}
