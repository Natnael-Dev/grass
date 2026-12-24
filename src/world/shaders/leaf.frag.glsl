#include <grass_common>
uniform sampler2D uLeaf;
in vec2 vUv;
in vec3 vWorld;
in vec3 vNormal;
in float vLit;
out vec4 outColor;

void main() {
  vec4 tex = texture(uLeaf, vUv);
  #ifdef DEPTH_PASS
    if (tex.a < 0.4) discard;
    outColor = vec4(1.0);
  #else
    // Mips thin out cut-out leaves; push coverage back up, then sharpen to one pixel.
    vec2 texel = vUv * vec2(textureSize(uLeaf, 0));
    float mip = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
    float a = tex.a * (1.0 + mip * 0.16);
    a *= smoothstep(0.7, 1.5, distance(vWorld, cameraPosition)); // never slap the lens
    a = (a - 0.42) / max(fwidth(a), 1e-3) + 0.5;
    if (a < 0.5 * float(1 - COVERAGE) + 0.02) discard;

    vec3 view = normalize(vWorld - cameraPosition);
    vec3 n = normalize(vNormal);
    float through = pow(max(dot(view, uSun), 0.0), 2.0);
    float front = smoothstep(-0.35, 1.0, dot(n, uSun));
    vec3 light = SUN_LIGHT * vLit * (0.6 * front + 0.025 * through * vec3(0.9, 1.0, 0.3));
    light += SKY_LIGHT * (0.42 + 0.4 * n.y);
    outColor = vec4(haze(tex.rgb * vec3(0.40, 0.33, 0.36) * light, vWorld), clamp(a, 0.0, 1.0));
  #endif
}
