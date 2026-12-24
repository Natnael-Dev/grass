#include <grass_common>
in vec4 aLeaf;           // crown-relative normal, flutter phase
in float aAxis;          // distance from the trunk line, drives sway
out vec2 vUv;
out vec3 vWorld;
out vec3 vNormal;
out float vLit;

void main() {
  mat4 model = modelMatrix * instanceMatrix;
  vec3 local = position;
  vec4 world = model * vec4(local, 1.0);
  #ifndef DEPTH_PASS
    vec3 base = model[3].xyz;
    vec2 wind = windAt(base.xz);
    float lift = local.y / 12.0;
    float phase = aLeaf.w * 6.2831853 + base.x;
    world.xz += wind * lift * lift * 0.45;
    #ifdef LEAF
      float flutter = 0.018 + 0.09 * length(wind);
      world.xyz += vec3(
        sin(uTime * 2.1 + phase),
        sin(uTime * 2.7 + phase * 1.7) * 0.8,
        cos(uTime * 1.8 + phase * 1.3)
      ) * flutter * (0.35 + aAxis * 0.35);
    #endif
  #endif
  vWorld = world.xyz;
  vUv = uv;
  #ifdef LEAF
    vNormal = normalize(mat3(model) * aLeaf.xyz);
    #ifndef DEPTH_PASS
      vLit = shadowAt(world.xyz + uSun * 0.7);
    #else
      vLit = 1.0;
    #endif
  #else
    vNormal = normalize(mat3(model) * normal);
    vLit = 1.0;
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
