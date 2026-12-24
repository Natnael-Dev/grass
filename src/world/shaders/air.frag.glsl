in vec2 vUv;
in vec4 vColor;
out vec4 outColor;
void main() {
  float r = length(vUv);
  #if defined(SEEDS)
    // A parachute of fine hairs above a small seed.
    float hairs = smoothstep(0.75, 1.0, abs(sin(atan(vUv.x, vUv.y) * 6.0))) * smoothstep(1.0, 0.8, r);
    float a = max(hairs * 0.75, smoothstep(0.22, 0.1, r));
  #elif defined(RAIN)
    float a = 1.0 - abs(vUv.y);
  #elif defined(LEAVES)
    float wide = sqrt(max(0.0, 1.0 - vUv.y * vUv.y)) * (0.75 - 0.25 * vUv.y);
    if (abs(vUv.x) > wide) discard;
    float a = 1.0;
  #elif defined(FIREFLIES)
    float a = exp(-r * r * 26.0) * 5.0 + exp(-r * 4.2) * 0.32;
    a *= smoothstep(1.0, 0.7, r);
  #else
    float a = smoothstep(1.0, 0.2, r);
  #endif
  outColor = vec4(vColor.rgb, 1.0) * 1.0;
  outColor.a = vColor.a * a;
  #if defined(LEAVES)
    outColor.rgb *= 0.8 + 0.35 * step(0.0, vUv.x);
  #endif
}
