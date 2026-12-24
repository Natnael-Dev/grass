// Everything modelled in code: plants, places, animals and what the visitor holds.
#include <grass_common>
in vec4 aColor;          // albedo, translucency
in vec4 aJoint;
out vec4 vColor;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vLocal;

#if defined(PLANT)
  in vec4 iSpot;         // x, z, scale (negative once blown or picked), seed
  uniform vec2 uReach;   // where the model ends, and whether it shrinks away or hands over
  uniform vec4 uTrail[TRAIL];
#elif defined(ANIMAL)
  in vec4 iPose;         // wing angle, stride phase, stride size, neck angle
  #ifdef TINT
    in vec3 iTint;
  #endif
#endif

mat2 spin(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

void main() {
  vec3 p = position;
  vec3 n = normal;
  vLocal = position;
  vColor = aColor;

  #if defined(PLANT)
    vec2 xz = iSpot.xy;
    float size = abs(iSpot.z);
    float ground = PLANT_LEVEL;
    vec3 root = vec3(xz.x, ground, xz.y);
    float edge = distance(root, cameraPosition) * (0.9 + 0.2 * iSpot.w) / uReach.x;
    size *= uReach.y > 0.5 ? step(edge, 1.0) : 1.0 - smoothstep(0.8, 1.0, edge);
    if (iSpot.z < 0.0 && aJoint.y > 0.5) size = 0.0;
    float height = p.y;
    p *= size;
    mat2 turn = spin(iSpot.w * 91.7);
    p.xz = turn * p.xz;
    n.xz = turn * n.xz;
    if (aJoint.x > 0.0) {
      vec2 wind = windAt(xz);
      vec2 bend = wind * 0.34 + vec2(sin(uTime * 2.3 + iSpot.w * 40.0), cos(uTime * 1.9 + iSpot.w * 60.0)) * (0.02 + 0.05 * length(wind));
      for (int i = 0; i < TRAIL; i++) {
        vec2 away = xz - uTrail[i].xy;
        float d = length(away) + 1e-3;
        bend += away / d * uTrail[i].z * (1.0 - smoothstep(0.1, uTrail[i].w, d)) * 0.95;
      }
      bend *= aJoint.x;
      float lean = length(bend);
      float t = min(1.0, abs(height) * 2.2);
      p.xz += bend * p.y * t;
      p.y *= mix(1.0, inversesqrt(1.0 + lean * lean), t);
      n.xz += bend * n.y * 0.5;
    }
    if (aJoint.z > 0.5) root.y = fieldAt(xz + p.xz).x;
    vColor.rgb *= 0.78 + 0.44 * fract(iSpot.w * 13.7);
    vec3 world = root + p;
  #elif defined(ANIMAL)
    #ifdef TINT
      vColor.rgb *= mix(vec3(1.0), iTint, step(0.2, aColor.a));
    #endif
    // Joints turn parts around their pivot: wings about the body, legs and neck about the hips.
    if (aJoint.w > 0.5) {
      vec3 q = p - aJoint.xyz;
      if (aJoint.w < 2.5) {
        float side = aJoint.w < 1.5 ? 1.0 : -1.0;
        mat2 m = spin(iPose.x * side);
        q.xy = m * q.xy;
        n.xy = m * n.xy;
      } else {
        float a = aJoint.w < 3.5 ? sin(iPose.y) * iPose.z
          : aJoint.w < 4.5 ? sin(iPose.y + 2.6) * iPose.z
          : aJoint.w < 5.5 ? iPose.w : -iPose.z;
        mat2 m = spin(a);
        q.zy = m * q.zy;
        n.zy = m * n.zy;
      }
      p = aJoint.xyz + q;
    }
    mat4 model = modelMatrix * instanceMatrix;
    vec3 world = (model * vec4(p, 1.0)).xyz;
    n = mat3(model) * n;
  #else
    #ifdef CLOTH
      // Kite tails and cloth: the joint says how loose the point is.
      float loose = aJoint.x;
      p.x += sin(uTime * 6.0 - loose * 7.0) * 0.11 * loose;
      p.z += cos(uTime * 4.7 - loose * 5.0) * 0.15 * loose;
    #endif
    vec3 world = (modelMatrix * vec4(p, 1.0)).xyz;
    n = mat3(modelMatrix) * n;
  #endif

  vWorld = world;
  vNormal = normalize(n + vec3(0.0, 1e-4, 0.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
