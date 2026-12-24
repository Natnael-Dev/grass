#include <grass_common>
in vec4 aSpot;           // position, height
in vec2 aLook;           // atlas cell, tint
out vec2 vUv;
out vec3 vWorld;
out float vTint;
void main() {
  // Upright cards that always face the eye: they are never closer than the edge of the walk.
  vec2 to = normalize(cameraPosition.xz - aSpot.xz);
  vec3 p = aSpot.xyz + vec3(to.y, 0.0, -to.x) * position.x * aSpot.w * 0.78;
  p.y += position.y * aSpot.w - 0.6;
  vWorld = p;
  vUv = vec2((aLook.x + position.x + 0.5) / 4.0, position.y);
  vTint = aLook.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
